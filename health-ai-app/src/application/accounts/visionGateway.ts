import { AccountError } from './api.ts';
import type { RecipeExchange } from '../../domain/recipes/recommendation.ts';

type State = 'accepted' | 'queued' | 'dispatching' | 'succeeded' | 'failed' | 'cancelled' | 'delivery_uncertain';
export interface RecognitionResult {
  ok: true;
  httpStatus: number;
  content: string;
  model: string | null;
  finishReason: string | null;
  latencyMs: number | null;
  usage: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null;
    promptCacheHitTokens: number | null; promptCacheMissTokens: number | null } | null;
}
export type VisionStatus = {
  state: State;
  result?: RecognitionResult;
  requestId?: string;
  lookupTiming?: { startedAt: number; responseAt: number; waitMs?: number };
  userCancelled?: boolean;
  timedOut?: boolean;
};
export interface VisionGateway {
  identity(): string | null;
  /** The submit transport reports every HTTP start and honors abort before fetch. */
  tracksSubmitHttp?: boolean;
  submit(operation: string, base64: string, sha256: string, description: string | null, intent: 'initial' | 'append' | 'correction',
    options?: { signal?: AbortSignal; onHttpStart?: () => void }): Promise<VisionStatus>;
  lookup(operation: string, signal?: AbortSignal): Promise<VisionStatus>;
  lookupLong?(operation: string, waitMs: number, signal: AbortSignal): Promise<VisionStatus>;
  recommend?(operation: string, question: string, history: readonly RecipeExchange[], catalogVersion: string, signal?: AbortSignal): Promise<VisionStatus>;
}

function status(value: unknown): VisionStatus {
  const v = value as { state?: State; request_id?: unknown; error_code?: unknown; result?: { content?: unknown; model?: string; finish_reason?: string; usage?: Record<string, number> } } | null;
  if (!v?.state || !['accepted', 'queued', 'dispatching', 'succeeded', 'failed', 'cancelled', 'delivery_uncertain'].includes(v.state)) {
    throw new AccountError(502, 'invalid_gateway_response');
  }
  const requestId = typeof v.request_id === 'string' && /^[a-f0-9-]{36}$/i.test(v.request_id) ? v.request_id : undefined;
  const ids = requestId ? { requestId } : {};
  if (v.state !== 'succeeded') return {
    state: v.state, ...ids,
    ...(v.error_code === 'user_cancel_pending' || v.error_code === 'user_cancelled' ? { userCancelled: true } : {}),
    ...(v.error_code === 'provider_timeout' ? { timedOut: true } : {}),
  };
  const r = v.result;
  if (typeof r?.content !== 'string') throw new AccountError(502, 'invalid_gateway_result');
  const count = (key: string) => {
    const n = r.usage?.[key];
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
  };
  return { state: v.state, ...ids, result: { ok: true, httpStatus: 200, content: r.content, model: r.model ?? null,
    finishReason: r.finish_reason ?? null, latencyMs: count('provider_latency_ms'), usage: { promptTokens: count('prompt_tokens'),
      completionTokens: count('completion_tokens'), totalTokens: count('total_tokens'),
      promptCacheHitTokens: count('prompt_cache_hit_tokens'), promptCacheMissTokens: count('prompt_cache_miss_tokens') } } };
}

export function createVisionGateway(identity: VisionGateway['identity'],
  request: (path: string, body?: unknown, method?: string, signal?: AbortSignal, onHttpStart?: () => void, onHttpStatus?: (status: number) => void) => Promise<unknown>,
  tracksSubmitHttp = false, { recognitionWait = false } = {}): VisionGateway {
  const inFlight = new Map<string, Promise<VisionStatus>>();
  async function readStatus(operation: string, signal?: AbortSignal, waitMs?: number) {
    let startedAt: number | undefined;
    let responseAt: number | undefined;
    const path = '/v1/ai/operations/' + operation + (waitMs === undefined ? '' : '?wait_ms=' + waitMs);
    const result = status(await request(path, undefined, 'GET', signal,
      () => { startedAt = performance.now(); responseAt = undefined; },
      code => { if (code >= 200 && code < 300) responseAt = performance.now(); }));
    if (startedAt !== undefined && responseAt !== undefined) result.lookupTiming = { startedAt, responseAt, waitMs };
    return result;
  }
  async function lookup(operation: string, signal?: AbortSignal, waitMs?: number) {
    if (!recognitionWait) return readStatus(operation, signal);
    // Fallback must wait for the previous transport to unwind after an abort.
    let existing: Promise<VisionStatus> | undefined;
    while ((existing = inFlight.get(operation))) {
      await existing.catch(() => undefined);
    }
    if (signal?.aborted) throw new AccountError(0, 'cancelled');
    const result = readStatus(operation, signal, waitMs);
    inFlight.set(operation, result);
    try {
      return await result;
    } finally {
      inFlight.delete(operation);
    }
  }

  return {
    identity,
    tracksSubmitHttp,
    async submit(operation, base64, sha256, description, intent, options) {
      return status(await request('/v1/ai/recognitions', {
        operation_id: operation, contract_version: 'v1', consent_version: 'cost-notice-v1',
        image: { mime: 'image/jpeg', base64, sha256 }, user_description: description, intent,
      }, 'POST', options?.signal, options?.onHttpStart));
    },
    lookup,
    ...(recognitionWait ? { lookupLong: (operation, waitMs, signal) => lookup(operation, signal, waitMs) } : {}),
    async recommend(operation, question, history, catalogVersion, signal) {
      return status(await request('/v1/ai/recipe-recommendations', {
        operation_id: operation, consent_version: 'recipe-send-v2', catalog_version: catalogVersion, question, history,
      }, 'POST', signal));
    },
  };
}

/**
 * 香港服务器明确拒绝了提交（任务没有建立、没有调用模型）时的分类；返回 null 表示结果不确定，
 * 只能用同一操作标识查询，不能重新提交。503 只认服务端在建任务前给出的已知代码，
 * 代理层或未知原因的 5xx 一律按不确定处理。
 */
export type GatewayRejection = 'sign_in' | 'quota' | 'rate_limited' | 'service_unavailable' | 'rejected';
const DEFINITE_UNAVAILABLE = new Set(['dispatch_disabled', 'dispatch_isolated', 'price_unconfigured', 'budget_unconfigured',
  'real_vision_not_approved', 'real_vision_slot_unavailable', 'real_vision_scope', 'real_ai_disabled', 'real_ai_kind_disabled']);
export function classifyGatewayRejection(error: unknown): GatewayRejection | null {
  if (!(error instanceof AccountError)) return null;
  if (error.status === 401 || (error.status === 403 && error.code !== 'real_vision_scope')) return 'sign_in';
  if (error.status === 429) return error.code === 'budget_exhausted' ? 'quota' : 'rate_limited';
  if (DEFINITE_UNAVAILABLE.has(error.code) && (error.status === 503 || error.status === 403)) return 'service_unavailable';
  if ([400, 409, 413, 422].includes(error.status)) return 'rejected';
  return null;
}
