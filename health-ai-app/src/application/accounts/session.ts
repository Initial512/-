import { AccountError, accountUser, tokenPair, type AccountTransport, type AccountUser, type TokenPair } from './api.ts';
import { CURRENT_AGREEMENTS, hasCurrentAgreements, isAgreementReceipt } from './agreements.ts';
import type { SecretStorage } from '../../infrastructure/secrets/secretStorage.ts';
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
  private restoreCheck: { generation: number; work: Promise<void> } | null = null;
  private authenticationAttempt = 0;
  private readonly listeners = new Set<(state: AccountState) => void>();
  private readonly lateRevocations = new Map<number, string>();
  private writes: Promise<unknown> = Promise.resolve();
  readonly api: AccountTransport; private storage: SecretStorage; private now: () => number;
  private readonly networkDisconnected?: () => Promise<boolean>;
  constructor(api: AccountTransport, storage: SecretStorage, now = Date.now, networkDisconnected?: () => Promise<boolean>) {
    this.api = api;
    this.storage = storage;
    this.now = now;
    this.networkDisconnected = networkDisconnected;
  }
  subscribe(listener: (state: AccountState) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private publish(state: AccountState) {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }

  private persist(update: (current: Saved | null) => Saved | null, generation: number) {
    const work = this.writes.then(async () => {
      this.check(generation);
      const value = update(this.saved);
      if (value) await this.storage.setItemAsync(AUTH_STORAGE_KEY, JSON.stringify(value));
      else await this.storage.deleteItemAsync(AUTH_STORAGE_KEY);
      this.check(generation);
      this.saved = value;
      return value;
    });
    this.writes = work.catch(() => undefined);
    return work;
  }
  private check(g: number) { if (g !== this.generation) throw new AccountError(401, 'superseded'); }
  private checkIdentity(g: number, ownerUserId?: string) {
    this.check(g);
    if (ownerUserId !== undefined && this.state.user?.id !== ownerUserId) throw new AccountError(401, 'account_mismatch');
  }
  private checkRequest(g: number, ownerUserId?: string, signal?: AbortSignal) {
    this.checkIdentity(g, ownerUserId);
    if (signal?.aborted) throw new AccountError(0, 'cancelled');
  }
  async restore({ localFirst = false } = {}) {
    const g = this.generation;
    if (this.restoreCheck?.generation === g) {
      if (!localFirst) await this.restoreCheck.work;
      return;
    }
    const raw = await this.storage.getItemAsync(AUTH_STORAGE_KEY);
    this.check(g);
    this.saved = null;
    this.access = null;
    this.publish({ user: null, phase: 'signed_out' });
    if (!raw) return;
    try {
      const s = JSON.parse(raw) as Saved;
      s.user = accountUser(s.user);
      if (s.user.status !== 'active' || !['ready', 'rotating', 'offline', 'reauth'].includes(s.phase)) throw new Error('invalid');
      this.saved = s;
      this.publish({ user: s.user, phase: s.phase === 'reauth' ? 'reauth' : 'offline' });
    } catch { await this.persist(() => null, g); return; }
    const work = this.resumeRestoredSession();
    if (!localFirst) await work;
  }
  resumeRestoredSession(): Promise<void> {
    const g = this.generation;
    if (this.restoreCheck?.generation === g) return this.restoreCheck.work;
    if (this.state.phase !== 'offline' || this.saved?.phase !== 'ready' || !this.saved.refresh) return Promise.resolve();
    const work = Promise.resolve().then(async () => {
      this.check(g);
      await this.refresh();
      this.check(g);
      await this.readProfile();
    }).catch(() => {
      // Keep this account's local dataset on connection failure. refresh() owns the replay fence.
    }).finally(() => {
      if (this.restoreCheck?.work === work) this.restoreCheck = null;
    });
    this.restoreCheck = { generation: g, work };
    return work;
  }
  async login(email: string, password: string, agreed = false) {
    return this.authenticate('/v1/auth/login', email, password, agreed);
  }
  async register(email: string, password: string, agreed = false) {
    return this.authenticate('/v1/auth/register', email, password, agreed);
  }
  private async authenticate(path: '/v1/auth/login' | '/v1/auth/register', email: string, password: string, agreed = false) {
    const attempt = ++this.authenticationAttempt;
    const before = this.generation;
    const pair = tokenPair(await this.api.request(path, { email, password, device_id: 'qingshi-android',
      ...(path === '/v1/auth/register' ? { agreements: CURRENT_AGREEMENTS } : {}) }));
    const stillCurrent = () => {
      this.check(before);
      if (attempt !== this.authenticationAttempt) throw new AccountError(401, 'superseded');
    };
    try {
      stillCurrent();
      let user = accountUser(await this.api.request('/v1/me', undefined, pair.access_token));
      stillCurrent();
      if (user.status !== 'active') throw new AccountError(401, 'auth');
      if (path === '/v1/auth/login' && user.agreements !== undefined && !hasCurrentAgreements(user.agreements)) {
        if (!agreed) throw new AccountError(403, 'agreements_required');
        const receipt = currentReceipt(await this.api.request('/v1/me/agreements', CURRENT_AGREEMENTS, pair.access_token, 'PUT'));
        stillCurrent();
        user = { ...user, agreements: receipt };
      }
      const oldAccess = this.access;
      const switching = this.state.user !== null && this.state.user.id !== user.id;
      if (this.flight && switching) this.lateRevocations.set(before, '/v1/auth/logout');
      const g = ++this.generation;
      this.flight = null;
      this.access = null;
      await this.accept(pair, () => user, g);
      if (switching && oldAccess) void this.revoke('/v1/auth/logout', oldAccess);
      return user;
    } catch (error) {
      await this.revoke('/v1/auth/logout', pair.access_token);
      throw error;
    }
  }

  private async revoke(path: string, token: string): Promise<boolean> {
    try { await this.api.request(path, {}, token); return true; }
    catch { return false; }
  }

  private async accept(pair: TokenPair, user: (current: Saved | null) => AccountUser, g: number, phase: 'ready' | 'offline' = 'ready') {
    registerSecretForRedaction(pair.access_token);
    registerSecretForRedaction(pair.refresh_token);
    const saved = await this.persist(current => ({ user: user(current), phase: 'ready', refresh: pair.refresh_token }), g);
    this.check(g);
    this.access = pair.access_token; this.expires = this.now() + pair.expires_in * 1000;
    this.publish({ user: saved!.user, phase });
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
          this.publish({ user: this.saved?.user ?? previous.user, phase: 'offline' });
          throw new AccountError(0, 'network');
        }
      }
      // Persist BEFORE dispatch: process death/response loss cannot replay old refresh.
      await this.persist(current => {
        if (current?.phase !== 'ready' || current.refresh !== previous.refresh) throw new AccountError(401, 'reauth');
        return { user: current.user, phase: 'rotating' };
      }, g);
      this.check(g);
      let pair: TokenPair | undefined;
      try {
        pair = tokenPair(await this.api.request('/v1/auth/refresh', { refresh_token: previous.refresh }));
        this.check(g);
        await this.accept(pair, current => current?.user ?? previous.user, g, this.restoreCheck?.generation === g ? 'offline' : 'ready');
        return pair.access_token;
      } catch (error) {
        if (g === this.generation) {
          this.access = null;
          const phase = isUnavailable(error) ? 'offline' : 'reauth';
          const saved = await this.persist(current => ({ user: current?.user ?? previous.user, phase }), g);
          this.publish({ user: saved!.user, phase });
        } else if (pair) {
          const path = this.lateRevocations.get(g);
          if (path) await this.revoke(path, pair.access_token);
        }
        throw error;
      }
    })();
    this.flight = work;
    void work.finally(() => { if (this.flight === work) this.flight = null; this.lateRevocations.delete(g); }).catch(() => undefined);
    return work;
  }
  authorized(path: string, body?: unknown, method?: string, observeHttp?: (status: number) => void, expectedOwnerUserId?: string,
    signal?: AbortSignal, onHttpStart?: () => void) {
    const g = this.generation;
    this.checkRequest(g, expectedOwnerUserId, signal);
    const pending = this.restoreCheck;
    if (!pending || pending.generation !== g) return this.requestAuthorized(path, body, method, observeHttp, g, expectedOwnerUserId, signal, onHttpStart);
    return pending.work.then(() => {
      this.checkRequest(g, expectedOwnerUserId, signal);
      return this.requestAuthorized(path, body, method, observeHttp, g, expectedOwnerUserId, signal, onHttpStart);
    });
  }
  private async requestAuthorized(path: string, body?: unknown, method?: string, observeHttp?: (status: number) => void,
    g = this.generation, expectedOwnerUserId?: string, signal?: AbortSignal, onHttpStart?: () => void) {
    this.checkRequest(g, expectedOwnerUserId, signal);
    if (path.startsWith('/v1/ai/') && !hasCurrentAgreements(this.state.user?.agreements)) {
      throw new AccountError(403, 'agreements_required');
    }
    const send = async (token: string) => {
      this.checkRequest(g, expectedOwnerUserId, signal);
      try {
        const result = await (observeHttp && this.api.requestWithHttpStatus
          ? this.api.requestWithHttpStatus(path, body, token, method, observeHttp, signal, onHttpStart)
          : this.api.request(path, body, token, method, signal, onHttpStart));
        this.checkIdentity(g, expectedOwnerUserId);
        return result;
      } catch (error) {
        if (!(error instanceof AccountError) || error.status !== 401) throw error;
        this.checkIdentity(g, expectedOwnerUserId);
        // Older servers used 401 for both a wrong current password and a stale token.
        if (path === '/v1/auth/password/change' || (path === '/v1/me' && method === 'DELETE')) {
          try {
            const user = accountUser(await this.api.request('/v1/me', undefined, token));
            this.checkIdentity(g, expectedOwnerUserId);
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
    let token: string;
    try { token = this.access && this.expires > this.now() + 5000 ? this.access : await this.refresh(); }
    catch (error) {
      this.checkIdentity(g, expectedOwnerUserId);
      if (signal?.aborted) throw new AccountError(0, 'cancelled');
      throw error;
    }
    this.checkRequest(g, expectedOwnerUserId, signal);
    try { return await send(token); }
    catch (error) {
      if (!(error instanceof AccountError) || error.status !== 401) throw error;
      this.checkIdentity(g, expectedOwnerUserId);
      if (signal?.aborted) throw error;
      if (path === '/v1/ai/recognitions') {
        if ((!this.access || this.access === token) && !this.flight) await this.requireLogin(g);
        throw error;
      }
      // Another request may already have rotated the token while this response was delayed.
      let next: string;
      try { next = this.access && this.access !== token ? this.access : await this.refresh(); }
      catch (refreshError) {
        this.checkIdentity(g, expectedOwnerUserId);
        if (signal?.aborted) throw error;
        throw refreshError;
      }
      this.checkIdentity(g, expectedOwnerUserId);
      if (signal?.aborted) throw error;
      try { return await send(next); }
      catch (again) {
        this.checkIdentity(g, expectedOwnerUserId);
        if (again instanceof AccountError && again.status === 401) await this.requireLogin(g);
        throw again;
      }
    }
  }
  async me() {
    const pending = this.restoreCheck;
    if (pending?.generation === this.generation) {
      await pending.work;
      this.check(pending.generation);
    }
    return this.readProfile();
  }
  private async readProfile() {
    const g = this.generation;
    try {
      const user = accountUser(await this.requestAuthorized('/v1/me'));
      this.check(g);
      if (user.id !== this.state.user?.id || user.status !== 'active') {
        await this.requireLogin(g);
        throw new AccountError(401, 'identity_changed');
      }
      const latest = await this.persist(current => {
        if (!current || current.user.id !== user.id) return current;
        const receipt = current.user.agreements;
        const agreements = receipt && (!user.agreements || receipt.accepted_at > user.agreements.accepted_at) ? receipt : user.agreements;
        return { ...current, user: { ...user, agreements } };
      }, g);
      this.check(g);
      if (latest?.phase === 'ready' && this.access) this.publish({ user: latest.user, phase: 'ready' });
      else if (latest) this.publish({ ...this.state, user: latest.user });
      return user;
    } catch (error) {
      if (g === this.generation && this.state.user && isUnavailable(error)) {
        this.publish({ user: this.state.user, phase: 'offline' });
      }
      throw error;
    }
  }
  async acceptAgreements() {
    const g = this.generation;
    const result = currentReceipt(await this.authorized('/v1/me/agreements', CURRENT_AGREEMENTS, 'PUT'));
    this.check(g);
    const saved = await this.persist(current => {
      if (!current) throw new AccountError(401, 'reauth');
      return { ...current, user: { ...current.user, agreements: result } };
    }, g);
    this.check(g);
    this.publish({ ...this.state, user: saved!.user });
  }
  private async requireLogin(g: number) {
    this.check(g);
    this.access = null;
    const saved = await this.persist(current => current ? { user: current.user, phase: 'reauth' } : null, g);
    this.publish({ user: saved?.user ?? null, phase: saved ? 'reauth' : 'signed_out' });
  }
  private async clearSession(g: number) {
    this.check(g);
    const next = ++this.generation;
    this.authenticationAttempt++;
    this.access = null; this.flight = null;
    this.publish({ user: null, phase: 'signed_out' });
    await this.persist(() => null, next);
  }
  async logout(all = false) {
    const path = all ? '/v1/auth/logout-all' : '/v1/auth/logout';
    if (this.flight) this.lateRevocations.set(this.generation, path);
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
