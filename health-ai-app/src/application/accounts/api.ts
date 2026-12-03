import { CURRENT_AGREEMENTS, isAgreementReceipt, type AgreementReceipt } from './agreements.ts';
import { CENTRAL_MEAL_V2_FORMAT } from '../../domain/recognition/foodRecognition.ts';

export interface AccountUser { id: string; email: string | null; status: 'pending_verification' | 'active' | 'disabled' | 'deleting' | 'deleted'; email_verified?: boolean; agreements?: AgreementReceipt | null }
export interface TokenPair { access_token: string; refresh_token: string; expires_in: number; token_type: string }
export class AccountError extends Error {
  readonly kind: 'auth' | 'forbidden' | 'limited' | 'network' | 'server' | 'invalid';
  readonly status: number; readonly code: string; readonly retryAfterMs?: number;
  constructor(status: number, code: string, retryAfterMs?: number) {
    super(code === 'incorrect_password' ? '当前密码不正确，请重试' : code === 'agreement_version_changed' ? '协议版本已更新，请更新应用后查看并确认' : code === 'agreements_required' ? '请联网确认当前版本的用户协议和隐私政策' : code === 'agreement_api_unsupported' ? '账号服务版本暂不支持保存协议记录，请更新服务后重试' : code === 'email_in_use' ? '该邮箱已注册，请直接登录' : status === 401 ? '登录已失效或邮箱密码不正确，请重新登录' : status === 403 ? '此账号无权执行该操作' : status === 429 ? '操作频繁，请稍后再试' : status === 0 ? '网络不可用，本机记录仍然保留' : status >= 500 ? '账号服务暂时不可用，请稍后重试' : '请求未被账号服务接受，请检查资料后重试');
    this.status = status; this.code = code; this.retryAfterMs = retryAfterMs;
    this.kind = status === 401 ? 'auth' : status === 403 ? 'forbidden' : status === 429 ? 'limited' : status === 0 ? 'network' : status >= 500 ? 'server' : 'invalid';
  }
}
export interface AccountTransport {
  request(path: string, body?: unknown, access?: string, method?: string, signal?: AbortSignal, onHttpStart?: () => void): Promise<unknown>;
  requestWithHttpStatus?(path: string, body: unknown, access: string | undefined, method: string | undefined,
    observeHttp: (status: number) => void, signal?: AbortSignal, onHttpStart?: () => void): Promise<unknown>;
}
export function accountUser(value: unknown): AccountUser {
  const v = value as Partial<AccountUser> | null;
  if (!v || typeof v.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(v.id) || (v.email !== null && typeof v.email !== 'string') || !['pending_verification', 'active', 'disabled', 'deleting', 'deleted'].includes(v.status ?? '')) throw new AccountError(502, 'invalid_response');
  if (v.email_verified !== undefined && typeof v.email_verified !== 'boolean') throw new AccountError(502, 'invalid_response');
  if (v.agreements != null && !isAgreementReceipt(v.agreements)) throw new AccountError(502, 'invalid_response');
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
  async function request(path: string, body?: unknown, access?: string, method = body === undefined ? 'GET' : 'POST',
    observeHttp?: (status: number) => void, signal?: AbortSignal, onHttpStart?: () => void) {
    const aiSubmit = (path === '/v1/ai/recognitions' || path === '/v1/ai/recipe-recommendations') && method === 'POST';
    const lookup = /^\/v1\/ai\/operations\/[0-9a-f-]{36}(?:\?wait_ms=[0-9]{1,4})?$/i.test(path) && method === 'GET';
    const sync = (/^\/v1\/sync\/(consent|bootstrap|push|pull|reset|photos\/(consent|upload|download|verify))$/.test(path) && method === 'POST')
      || (path === '/v1/sync/consent' && (method === 'GET' || method === 'DELETE'));
    if (!aiSubmit && !lookup && !sync && !/^\/v1\/(auth\/[a-z/-]+|me(?:\/agreements)?)$/.test(path)) throw new Error('账号接口路径无效');
    const operation = aiSubmit ? (body as { operation_id?: string })?.operation_id : undefined;
    if (aiSubmit && !/^[0-9a-f-]{36}$/i.test(operation ?? '')) throw new Error('AI 操作标识无效');
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) onExternalAbort();
      else signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      if (signal?.aborted) throw new AccountError(0, 'cancelled');
      const sending = fetcher(origin + path, { method, headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: `Bearer ${access}` } : {}),
        ...(path === '/v1/me' && method === 'GET' ? { 'X-Qingshi-Privacy-Version': CURRENT_AGREEMENTS.privacy_version } : {}),
        ...(path === '/v1/ai/recognitions' && method === 'POST' ? { 'X-Qingshi-Recognition-Format': CENTRAL_MEAL_V2_FORMAT } : {}),
        ...(operation ? { 'Idempotency-Key': operation } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal, redirect: 'error' });
      // The request has entered fetch, including any body serialization above.
      try { onHttpStart?.(); } catch { /* Observation cannot affect the request. */ }
      const response = await sending;
      try { observeHttp?.(response.status); } catch { /* Observation cannot affect the request. */ }
      if (!response.ok) {
        // Read only known account codes and the stable AI error code, never server messages.
        const reported: unknown = await Promise.resolve().then(() => response.json())
          .then(v => (v as { error?: { code?: unknown } } | null)?.error?.code, () => null);
        const knownAccountCode = (response.status === 400 && reported === 'incorrect_password')
          || (response.status === 409 && reported === 'agreement_version_changed')
          || (response.status === 403 && reported === 'sync_consent_required'
            && (path === '/v1/auth/login' || path === '/v1/auth/register'));
        if (path === '/v1/auth/register' && response.status === 409 && !knownAccountCode) throw new AccountError(409, 'email_in_use');
        if (!aiSubmit && !lookup && !sync && !knownAccountCode) {
          const agreementApiUnsupported = path === '/v1/me/agreements'
            && [400, 404, 422].includes(response.status);
          throw new AccountError(response.status, agreementApiUnsupported ? 'agreement_api_unsupported' : 'request_failed');
        }
        const retryAfterHeader = response.headers.get('Retry-After');
        const retryAfter = Number(retryAfterHeader);
        const retryAfterMs = response.status === 429 && retryAfterHeader !== null && Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter * 1000 : undefined;
        throw new AccountError(response.status, typeof reported === 'string' && /^[a-z_]{1,64}$/.test(reported) ? reported : 'request_failed', retryAfterMs);
      }
      return response.status === 204 ? undefined : await response.json();
    } catch (error) { if (error instanceof AccountError) throw error; throw new AccountError(0, 'network'); }
    finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }
  return {
    request: (path, body, access, method, signal, onHttpStart) => request(path, body, access, method, undefined, signal, onHttpStart),
    requestWithHttpStatus: request,
  };
}
