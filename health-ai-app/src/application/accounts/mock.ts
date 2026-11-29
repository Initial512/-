/** Local development-only synthetic backend. State is encrypted in its own SecureStore slot. */
import { AccountError, type AccountTransport, type AccountUser } from './api.ts';
import { CURRENT_AGREEMENTS, hasCurrentAgreements } from './agreements.ts';
import type { SecretStorage } from '../../infrastructure/secrets/secretStorage.ts';
type User = AccountUser & { passwordHash: string };
type Session = { user: string; accessHash: string; refreshHash: string; family: string; rotated: boolean; revoked: boolean; expires: number };
type State = { users: User[]; sessions: Session[] };
export class SyntheticAccountBackend implements AccountTransport {
  private chain: Promise<unknown> = Promise.resolve();
  private storage: SecretStorage; private id: () => string; private hash: (s: string) => Promise<string>;
  constructor(storage: SecretStorage, id: () => string, hash: (s: string) => Promise<string>) { this.storage = storage; this.id = id; this.hash = hash; }
  private key = 'qingshi_account_mock_backend_v1';
  private async load(): Promise<State> { const raw = await this.storage.getItemAsync(this.key); try { return raw ? JSON.parse(raw) as State : { users: [], sessions: [] }; } catch { throw new AccountError(500, 'mock_storage'); } }
  request(path: string, input?: unknown, access?: string, method?: string, _signal?: AbortSignal): Promise<unknown> {
    const run = this.chain.then(async () => {
      const s = await this.load();
      for (const user of s.users) {
        if (user.status === 'pending_verification') {
          user.status = 'active';
          user.email_verified = false;
        }
      }
      const body = (input ?? {}) as Record<string, string> & { agreements?: typeof CURRENT_AGREEMENTS };
      const email = body.email?.trim().toLowerCase();
      let result: unknown;
      const receipt = (versions: unknown) => {
        const v = versions as typeof CURRENT_AGREEMENTS | undefined;
        if (v?.terms_version !== CURRENT_AGREEMENTS.terms_version || v?.privacy_version !== CURRENT_AGREEMENTS.privacy_version) {
          throw new AccountError(409, 'agreement_version_changed');
        }
        return { ...CURRENT_AGREEMENTS, accepted_at: Math.floor(Date.now() / 1000) };
      };
      const accessHash = access ? await this.hash(access) : '';
      const a = s.sessions.find(v => v.accessHash === accessHash && !v.revoked && !v.rotated && v.expires > Date.now());
      const user = a ? s.users.find(u => u.id === a.user) : undefined;
      const requireUser = () => { if (!user || !a || user.status !== 'active') throw new AccountError(401, 'auth'); return user; };
      const issue = async (u: User, family = this.id()) => {
        const token = this.id() + this.id(); const refresh = this.id() + this.id();
        s.sessions.push({ user: u.id, accessHash: await this.hash(token), refreshHash: await this.hash(refresh), family, rotated: false, revoked: false, expires: Date.now() + 600000 });
        return { access_token: token, refresh_token: refresh, expires_in: 600, token_type: 'bearer' };
      };
      const revoke = (uid: string) => { for (const t of s.sessions) if (t.user === uid) t.revoked = true; };
      if (path === '/v1/auth/register') {
        if (!email?.includes('@') || (body.password?.length ?? 0) < 12) throw new AccountError(422, 'invalid');
        if (s.users.some(v => v.email === email)) throw new AccountError(409, 'email_in_use');
        const u: User = { id: this.id(), email, status: 'active', email_verified: false, passwordHash: await this.hash(body.password!) };
        if (body.agreements) u.agreements = receipt(body.agreements);
        s.users.push(u);
        result = await issue(u);
      } else if (path === '/v1/auth/login') {
        const u = s.users.find(v => v.email === email && v.status === 'active');
        if (!u || u.passwordHash !== await this.hash(body.password ?? '')) throw new AccountError(401, 'auth');
        result = await issue(u);
      } else if (path === '/v1/auth/refresh') {
        const h = await this.hash(body.refresh_token ?? '');
        const t = s.sessions.find(v => v.refreshHash === h);
        if (t?.rotated) { for (const v of s.sessions) if (v.family === t.family) v.revoked = true; await this.storage.setItemAsync(this.key, JSON.stringify(s)); throw new AccountError(401, 'auth'); }
        const u = t && s.users.find(v => v.id === t.user);
        if (!t || t.revoked || !u || u.status !== 'active') throw new AccountError(401, 'auth');
        t.rotated = true; result = await issue(u, t.family);
      } else {
        const u = requireUser();
        if (path === '/v1/me' && method !== 'DELETE') result = { id: u.id, email: u.email, status: u.status, email_verified: u.email_verified ?? false, agreements: u.agreements ?? null };
        else if (path === '/v1/me/agreements' && method === 'PUT') {
          const requested = receipt(body);
          if (!hasCurrentAgreements(u.agreements)) u.agreements = requested;
          result = u.agreements;
        }
        else if (path === '/v1/auth/logout-all') revoke(u.id);
        else if (path === '/v1/auth/logout') { for (const t of s.sessions) if (t.family === a!.family) t.revoked = true; }
        else if (path === '/v1/auth/password/change') {
          if (u.passwordHash !== await this.hash(body.current_password ?? '')) throw new AccountError(400, 'incorrect_password');
          u.passwordHash = await this.hash(body.password!); revoke(u.id);
        } else if (path === '/v1/me' && method === 'DELETE') {
          if (u.passwordHash !== await this.hash(body.password ?? '')) throw new AccountError(400, 'incorrect_password');
          u.status = 'deleting'; revoke(u.id); result = { status: 'deleting', retention_days: 30 };
        } else throw new AccountError(404, 'not_found');
      }
      await this.storage.setItemAsync(this.key, JSON.stringify(s));
      return result;
    });
    this.chain = run.catch(() => undefined);
    return run;
  }
}
