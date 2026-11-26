import { AccountError, accountUser, tokenPair, type AccountTransport, type AccountUser, type TokenPair } from './api.ts';
import { CURRENT_AGREEMENTS, hasCurrentAgreements, isAgreementReceipt } from './agreements.ts';
import type { SecretStorage } from '../../infrastructure/secrets/apiKeyStore.ts';
import { registerSecretForRedaction } from '../../infrastructure/logging/logger.ts';
export const AUTH_STORAGE_KEY = 'qingshi_account_session_v1';
type Saved = { user: AccountUser; phase: 'ready' | 'rotating' | 'offline' | 'reauth'; refresh?: string };
export interface AccountState { user: AccountUser | null; phase: 'signed_out' | 'ready' | 'offline' | 'reauth' }
function currentReceipt(value: unknown) {
  if (!isAgreementReceipt(value) || !hasCurrentAgreements(value)) throw new AccountError(502, 'invalid_response');
  return value;
}
const isUnavailable = (error: unknown) => error instanceof AccountError && (error.kind === 'network' || error.kind === 'server');
/** Opaque tokens. One secure-store envelope; serialized writes plus generation fencing. */
export class AccountSession {
  state: AccountState = { user: null, phase: 'signed_out' };
  private saved: Saved | null = null;
  private access: string | null = null;
  private expires = 0;
  private generation = 0;
  private flight: Promise<string> | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  readonly api: AccountTransport; private storage: SecretStorage; private now: () => number;
  private readonly networkDisconnected?: () => Promise<boolean>;
  constructor(api: AccountTransport, storage: SecretStorage, now = Date.now, networkDisconnected?: () => Promise<boolean>) {
    this.api = api;
    this.storage = storage;
    this.now = now;
    this.networkDisconnected = networkDisconnected;
  }
  private persist(value: Saved | null, generation: number) {
    const work = this.writes.then(async () => {
      if (generation !== this.generation) return;
      if (value) await this.storage.setItemAsync(AUTH_STORAGE_KEY, JSON.stringify(value));
      else await this.storage.deleteItemAsync(AUTH_STORAGE_KEY);
      if (generation === this.generation) this.saved = value;
    });
    this.writes = work.catch(() => undefined);
    return work;
  }
  private check(g: number) { if (g !== this.generation) throw new AccountError(401, 'superseded'); }
  async restore() {
    const g = this.generation;
    const raw = await this.storage.getItemAsync(AUTH_STORAGE_KEY);
    this.check(g);
    this.saved = null;
    this.access = null;
    this.state = { user: null, phase: 'signed_out' };
    if (!raw) return;
    try {
      const s = JSON.parse(raw) as Saved;
      s.user = accountUser(s.user);
      if (s.user.status !== 'active' || !['ready', 'rotating', 'offline', 'reauth'].includes(s.phase)) throw new Error('invalid');
      this.saved = s;
      this.state = { user: s.user, phase: s.phase === 'reauth' ? 'reauth' : 'offline' };
    } catch { await this.persist(null, g); return; }
    if (this.saved?.phase === 'ready' && this.saved.refresh) {
      try { await this.refresh(); await this.me(); }
      catch { /* Preserve this account's local dataset, never replay an uncertain refresh. */ }
    }
  }
  async login(email: string, password: string, agreed = false) {
    return this.authenticate('/v1/auth/login', email, password, agreed);
  }
  async register(email: string, password: string) {
    return this.authenticate('/v1/auth/register', email, password);
  }
  private async authenticate(path: '/v1/auth/login' | '/v1/auth/register', email: string, password: string, agreed = false) {
    if (this.flight) await this.flight.catch(() => undefined);
    const g = ++this.generation;
    const pair = tokenPair(await this.api.request(path, { email, password, device_id: 'qingshi-android',
      ...(path === '/v1/auth/register' ? { agreements: CURRENT_AGREEMENTS } : {}) }));
    this.check(g);
    let user = accountUser(await this.api.request('/v1/me', undefined, pair.access_token));
    this.check(g);
    if (user.status !== 'active') throw new AccountError(401, 'auth');
    if (path === '/v1/auth/login' && user.agreements !== undefined && !hasCurrentAgreements(user.agreements)) {
      if (!agreed) throw new AccountError(403, 'agreements_required');
      const receipt = currentReceipt(await this.api.request('/v1/me/agreements', CURRENT_AGREEMENTS, pair.access_token, 'PUT'));
      this.check(g);
      user = { ...user, agreements: receipt };
    }
    await this.accept(pair, user, g);
    return user;
  }
  private async accept(pair: TokenPair, user: AccountUser, g: number) {
    registerSecretForRedaction(pair.access_token);
    registerSecretForRedaction(pair.refresh_token);
    await this.persist({ user, phase: 'ready', refresh: pair.refresh_token }, g);
    this.check(g);
    this.access = pair.access_token; this.expires = this.now() + pair.expires_in * 1000;
    this.state = { user, phase: 'ready' };
  }
  refresh(): Promise<string> {
    if (this.flight) return this.flight;
    const g = this.generation;
    const previous = this.saved;
    const work = (async () => {
      if (!previous?.refresh || previous.phase !== 'ready') throw new AccountError(401, 'reauth');
      if (this.networkDisconnected) {
        const disconnected = await this.networkDisconnected().catch(() => false);
        this.check(g);
        if (disconnected) {
          this.state = { user: previous.user, phase: 'offline' };
          throw new AccountError(0, 'network');
        }
      }
      // Persist BEFORE dispatch: process death/response loss cannot replay old refresh.
      await this.persist({ user: previous.user, phase: 'rotating' }, g);
      this.check(g);
      try {
        const pair = tokenPair(await this.api.request('/v1/auth/refresh', { refresh_token: previous.refresh }));
        this.check(g);
        await this.accept(pair, previous.user, g);
        return pair.access_token;
      } catch (error) {
        if (g === this.generation) {
          this.access = null;
          const phase = isUnavailable(error) ? 'offline' : 'reauth';
          this.state = { user: previous.user, phase };
          await this.persist({ user: previous.user, phase }, g);
        }
        throw error;
      }
    })();
    this.flight = work;
    void work.finally(() => { if (this.flight === work) this.flight = null; }).catch(() => undefined);
    return work;
  }
  async authorized(path: string, body?: unknown, method?: string) {
    const g = this.generation;
    if (path.startsWith('/v1/ai/') && !hasCurrentAgreements(this.state.user?.agreements)) {
      throw new AccountError(403, 'agreements_required');
    }
    const send = async (token: string) => {
      this.check(g);
      try {
        const result = await this.api.request(path, body, token, method);
        this.check(g);
        return result;
      } catch (error) {
        if (!(error instanceof AccountError) || error.status !== 401) throw error;
        this.check(g);
        // Older servers used 401 for both a wrong current password and a stale token.
        if (path === '/v1/auth/password/change' || (path === '/v1/me' && method === 'DELETE')) {
          try {
            const user = accountUser(await this.api.request('/v1/me', undefined, token));
            this.check(g);
            if (user.id === this.state.user?.id && user.status === 'active') {
              throw new AccountError(400, 'incorrect_password');
            }
          } catch (failure) {
            if (!(failure instanceof AccountError) || failure.status !== 401) throw failure;
          }
        }
        throw error;
      }
    };
    const token = this.access && this.expires > this.now() + 5000 ? this.access : await this.refresh();
    try { return await send(token); }
    catch (error) {
      if (!(error instanceof AccountError) || error.status !== 401) throw error;
      this.check(g);
      if (path === '/v1/ai/recognitions') {
        await this.requireLogin(g);
        throw error;
      }
      // Another request may already have rotated the token while this response was delayed.
      const next = this.access && this.access !== token ? this.access : await this.refresh();
      try { return await send(next); }
      catch (again) {
        this.check(g);
        if (again instanceof AccountError && again.status === 401) await this.requireLogin(g);
        throw again;
      }
    }
  }
  async me() {
    const g = this.generation;
    try {
      const user = accountUser(await this.authorized('/v1/me'));
      this.check(g);
      if (user.id !== this.state.user?.id || user.status !== 'active') {
        await this.requireLogin(g);
        throw new AccountError(401, 'identity_changed');
      }
      this.state = { user, phase: 'ready' };
      if (this.saved) await this.persist({ ...this.saved, user }, g);
      return user;
    } catch (error) {
      if (g === this.generation && this.state.user && isUnavailable(error)) {
        this.state = { user: this.state.user, phase: 'offline' };
      }
      throw error;
    }
  }
  async acceptAgreements() {
    const g = this.generation;
    const result = currentReceipt(await this.authorized('/v1/me/agreements', CURRENT_AGREEMENTS, 'PUT'));
    this.check(g);
    const user = this.state.user;
    if (!user || !this.saved) throw new AccountError(401, 'reauth');
    const confirmed = { ...user, agreements: result };
    await this.persist({ ...this.saved, user: confirmed }, g);
    this.check(g);
    this.state = { user: confirmed, phase: 'ready' };
  }
  private async requireLogin(g: number) {
    this.access = null;
    const user = this.state.user;
    this.state = { user, phase: user ? 'reauth' : 'signed_out' };
    await this.persist(user ? { user, phase: 'reauth' } : null, g);
  }
  private async clearSession(g: number) {
    this.check(g);
    const next = ++this.generation;
    this.access = null; this.flight = null;
    this.state = { user: null, phase: 'signed_out' };
    await this.persist(null, next);
  }
  async logout(all = false) {
    const path = all ? '/v1/auth/logout-all' : '/v1/auth/logout';
    const access = this.expires > this.now() + 5000 ? this.access : null;
    const refresh = !this.flight && this.saved?.phase === 'ready' ? this.saved.refresh : undefined;
    await this.clearSession(this.generation);
    // Keep any replacement token in this call only. A crash cannot restore the signed-out session.
    if (access) {
      try { await this.api.request(path, {}, access); return true; }
      catch (error) {
        if (!(error instanceof AccountError) || error.status !== 401) return false;
      }
    }
    if (!refresh) return false;
    try {
      const pair = tokenPair(await this.api.request('/v1/auth/refresh', { refresh_token: refresh }));
      await this.api.request(path, {}, pair.access_token);
      return true;
    } catch { return false; }
  }
  async changePassword(current_password: string, password: string) {
    const g = this.generation;
    await this.authorized('/v1/auth/password/change', { current_password, password });
    await this.clearSession(g);
  }
  async deleteAccount(password: string, confirmed?: () => Promise<void>) {
    const g = this.generation;
    await this.authorized('/v1/me', { password }, 'DELETE');
    try { await confirmed?.(); }
    finally { await this.clearSession(g); }
  }
}
