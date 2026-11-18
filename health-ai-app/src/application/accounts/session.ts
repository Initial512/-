import { AccountError, accountUser, tokenPair, type AccountTransport, type AccountUser, type TokenPair } from './api.ts';
import type { SecretStorage } from '../../infrastructure/secrets/apiKeyStore.ts';
export const AUTH_STORAGE_KEY = 'qingshi_account_session_v1';
type Saved = { user: AccountUser; phase: 'ready' | 'rotating' | 'reauth'; refresh?: string };
export interface AccountState { user: AccountUser | null; phase: 'signed_out' | 'ready' | 'offline' | 'reauth' }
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
  constructor(api: AccountTransport, storage: SecretStorage, now = Date.now) { this.api = api; this.storage = storage; this.now = now; }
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
    if (!raw) return;
    try {
      const s = JSON.parse(raw) as Saved;
      s.user = accountUser(s.user);
      if (!['ready', 'rotating', 'reauth'].includes(s.phase)) throw new Error('invalid');
      this.saved = s;
      this.state = { user: s.user, phase: s.phase === 'ready' ? 'offline' : 'reauth' };
    } catch { await this.persist(null, g); return; }
    if (this.saved?.phase === 'ready' && this.saved.refresh) {
      try { await this.refresh(); await this.me(); }
      catch { /* Preserve this account's local dataset, never replay an uncertain refresh. */ }
    }
  }
  async login(email: string, password: string) {
    return this.authenticate('/v1/auth/login', email, password);
  }
  async register(email: string, password: string) {
    return this.authenticate('/v1/auth/register', email, password);
  }
  private async authenticate(path: '/v1/auth/login' | '/v1/auth/register', email: string, password: string) {
    const g = ++this.generation;
    this.access = null; this.flight = null;
    const previousUser = this.state.user;
    await this.persist(previousUser ? { user: previousUser, phase: 'reauth' } : null, g);
    this.check(g);
    this.state = { user: previousUser, phase: previousUser ? 'reauth' : 'signed_out' };
    const pair = tokenPair(await this.api.request(path, { email, password, device_id: 'qingshi-android' }));
    this.check(g);
    const user = accountUser(await this.api.request('/v1/me', undefined, pair.access_token));
    this.check(g);
    await this.accept(pair, user, g);
    return user;
  }
  private async accept(pair: TokenPair, user: AccountUser, g: number) {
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
          this.state = { user: previous.user, phase: 'reauth' };
          await this.persist({ user: previous.user, phase: 'reauth' }, g);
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
    const token = this.access && this.expires > this.now() + 5000 ? this.access : await this.refresh();
    this.check(g);
    try { const result = await this.api.request(path, body, token, method); this.check(g); return result; }
    catch (error) {
      if (!(error instanceof AccountError) || error.status !== 401) throw error;
      this.check(g);
      if (path === '/v1/ai/recognitions') {
        await this.requireLogin(g);
        throw error;
      }
      // Another request may already have rotated the token while this response was delayed.
      const next = this.access && this.access !== token ? this.access : await this.refresh();
      this.check(g);
      try { const result = await this.api.request(path, body, next, method); this.check(g); return result; }
      catch (again) {
        if (again instanceof AccountError && again.status === 401) await this.requireLogin(g);
        throw again;
      }
    }
  }
  async me() {
    const g = this.generation;
    const user = accountUser(await this.authorized('/v1/me'));
    this.check(g);
    if (user.id !== this.state.user?.id) throw new AccountError(401, 'identity_changed');
    this.state = { ...this.state, user };
    if (this.saved) await this.persist({ ...this.saved, user }, g);
    return user;
  }
  private async requireLogin(g: number) {
    this.access = null;
    const user = this.state.user;
    this.state = { user, phase: user ? 'reauth' : 'signed_out' };
    await this.persist(user ? { user, phase: 'reauth' } : null, g);
  }
  async logout(all = false) {
    const starting = this.generation;
    let token = this.access;
    if (all && this.saved?.phase === 'ready' && (!token || this.expires <= this.now())) {
      try { token = await this.refresh(); } catch { token = null; }
    }
    if (starting !== this.generation) return false;
    const g = ++this.generation;
    this.access = null; this.flight = null;
    this.state = { user: null, phase: 'signed_out' };
    await this.persist(null, g);
    if (token) {
      // Local isolation is unconditional, including offline/revoked server sessions.
      try { await this.api.request(all ? '/v1/auth/logout-all' : '/v1/auth/logout', {}, token); }
      catch { return false; }
    }
    return !!token;
  }
  async changePassword(current_password: string, password: string) {
    const g = this.generation;
    await this.authorized('/v1/auth/password/change', { current_password, password });
    if (g === this.generation) await this.logout();
  }
  async deleteAccount(password: string) {
    const g = this.generation;
    await this.authorized('/v1/me', { password }, 'DELETE');
    if (g === this.generation) await this.logout();
  }
}
