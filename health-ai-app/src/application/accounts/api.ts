export interface AccountUser { id: string; email: string | null; status: 'pending_verification' | 'active' | 'disabled' | 'deleting' | 'deleted'; email_verified?: boolean }
export interface TokenPair { access_token: string; refresh_token: string; expires_in: number; token_type: string }
export class AccountError extends Error {
  readonly kind: 'auth' | 'forbidden' | 'limited' | 'network' | 'server' | 'invalid';
  readonly status: number; readonly code: string;
  constructor(status: number, code: string) {
    super(code === 'email_in_use' ? '该邮箱已注册，请直接登录' : status === 401 ? '登录已失效或邮箱密码不正确，请重新登录' : status === 403 ? '此账号无权执行该操作' : status === 429 ? '操作频繁，请稍后再试' : status === 0 ? '网络不可用，本机记录仍然保留' : status >= 500 ? '账号服务暂时不可用，请稍后重试' : '请检查输入内容');
    this.status = status; this.code = code;
    this.kind = status === 401 ? 'auth' : status === 403 ? 'forbidden' : status === 429 ? 'limited' : status === 0 ? 'network' : status >= 500 ? 'server' : 'invalid';
  }
}
export interface AccountTransport {
  request(path: string, body?: unknown, access?: string, method?: string): Promise<unknown>;
}
export function accountUser(value: unknown): AccountUser {
  const v = value as Partial<AccountUser> | null;
  if (!v || typeof v.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(v.id) || (v.email !== null && typeof v.email !== 'string') || !['pending_verification', 'active', 'disabled', 'deleting', 'deleted'].includes(v.status ?? '')) throw new AccountError(502, 'invalid_response');
  if (v.email_verified !== undefined && typeof v.email_verified !== 'boolean') throw new AccountError(502, 'invalid_response');
  return v as AccountUser;
}
export function tokenPair(value: unknown): TokenPair {
  const v = value as Partial<TokenPair> | null;
  if (!v || typeof v.access_token !== 'string' || typeof v.refresh_token !== 'string' || !v.access_token || !v.refresh_token || typeof v.expires_in !== 'number' || !Number.isFinite(v.expires_in) || v.expires_in <= 0 || v.token_type !== 'bearer') throw new AccountError(502, 'invalid_response');
  return v as TokenPair;
}
export function createAccountHttp(base: string, fetcher: typeof fetch = fetch): AccountTransport {
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('账号服务必须使用 HTTPS');
  const origin = base.replace(/\/$/, '');
  return { async request(path, body, access, method = body === undefined ? 'GET' : 'POST') {
    const aiSubmit = (path === '/v1/ai/recognitions' || path === '/v1/ai/recipe-recommendations') && method === 'POST';
    const lookup = /^\/v1\/ai\/operations\/[0-9a-f-]{36}$/i.test(path) && method === 'GET';
    if (!aiSubmit && !lookup && !/^\/v1\/(auth\/[a-z/-]+|me)$/.test(path)) throw new Error('账号接口路径无效');
    const operation = aiSubmit ? (body as { operation_id?: string })?.operation_id : undefined;
    if (aiSubmit && !/^[0-9a-f-]{36}$/i.test(operation ?? '')) throw new Error('AI 操作标识无效');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetcher(origin + path, { method, headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: `Bearer ${access}` } : {}), ...(operation ? { 'Idempotency-Key': operation } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal, redirect: 'error' });
      if (!response.ok) {
        if (path === '/v1/auth/register' && response.status === 409) throw new AccountError(409, 'email_in_use');
        // AI routes expose a stable server error code (e.g. budget_exhausted); never read message or other fields.
        const reported = aiSubmit || lookup ? await Promise.resolve().then(() => response.json()).then(v => (v as { error?: { code?: unknown } } | null)?.error?.code, () => null) : null;
        throw new AccountError(response.status, typeof reported === 'string' && /^[a-z_]{1,64}$/.test(reported) ? reported : 'request_failed');
      }
      return response.status === 204 ? undefined : await response.json();
    } catch (error) { if (error instanceof AccountError) throw error; throw new AccountError(0, 'network'); }
    finally { clearTimeout(timer); }
  } };
}
