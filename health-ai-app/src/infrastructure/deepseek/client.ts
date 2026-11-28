import { selectDeepSeekTransport } from './transportGate.ts';
/**
 * DeepSeek HTTP 客户端：原生 fetch + AbortController，实现超时与取消。
 * Key 只出现在 Authorization 请求头中，绝不进入返回值、异常信息或日志。
 */
import { DEEPSEEK_CHAT_COMPLETIONS_URL, DEFAULT_TIMEOUT_MS } from './config.ts';
import { classifyHttpError, classifyThrown, type ClassifiedError } from './errors.ts';
import type { ChatCompletionBody } from './visionRequest.ts';

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; headers?: { get(name: string): string | null }; text(): Promise<string> }>;

export const MAX_RESPONSE_BYTES = 1024 * 1024;

export interface TokenUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  promptCacheHitTokens: number | null;
  promptCacheMissTokens: number | null;
}

export interface DeepSeekSuccess {
  ok: true;
  httpStatus: number;
  model: string | null;
  finishReason: string | null;
  content: string;
  usage: TokenUsage | null;
  latencyMs: number;
}

export interface DeepSeekFailure extends ClassifiedError {
  ok: false;
  latencyMs: number;
  /** Local identity gate stopped the request before fetch; this is not an HTTP 400. */
  transportBlocked?: true;
  startSkipped?: 'inactive' | 'aborted';
}

export type DeepSeekResult = DeepSeekSuccess | DeepSeekFailure;

export interface CallOptions {
  apiKey: string;
  body: ChatCompletionBody;
  fetchImpl?: FetchLike;
  /** The gate may call start once. It must never await the response inside its boundary. */
  startFetch?: (start: () => boolean) => Promise<'started' | 'inactive' | 'aborted'>;
  timeoutMs?: number;
  signal?: AbortSignal;
  now?: () => number;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function parseUsage(raw: unknown): TokenUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  return {
    promptTokens: num(u.prompt_tokens),
    completionTokens: num(u.completion_tokens),
    totalTokens: num(u.total_tokens),
    promptCacheHitTokens: num(u.prompt_cache_hit_tokens),
    promptCacheMissTokens: num(u.prompt_cache_miss_tokens),
  };
}

export async function callDeepSeekChat(opts: CallOptions): Promise<DeepSeekResult> {
  const now = opts.now ?? Date.now;
  const fetchImpl = selectDeepSeekTransport(opts.fetchImpl);
  if (!fetchImpl) return { ok: false, latencyMs: 0, errorClass: 'transport_blocked', httpStatus: null, message: '当前构建禁止真实 AI 网络请求', transportBlocked: true };
  const secrets = [opts.apiKey];
  const started = now();
  const controller = new AbortController();
  const ctx = { timedOut: false, cancelled: false };

  const onExternalAbort = () => {
    ctx.cancelled = true;
    controller.abort();
  };
  if (opts.signal) {
    if (opts.signal.aborted) onExternalAbort();
    else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let response: ReturnType<FetchLike> | undefined;
  const start = (): boolean => {
    if (controller.signal.aborted) return false;
    timer = setTimeout(() => {
      ctx.timedOut = true;
      controller.abort();
    }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      response = fetchImpl(DEEPSEEK_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${opts.apiKey}`,
        },
        body: JSON.stringify(opts.body),
        signal: controller.signal,
      });
    } catch (error) {
      response = Promise.reject(error);
    }
    // The transport can reject before the short database transaction commits.
    void response.catch(() => undefined);
    return true;
  };

  try {
    if (opts.startFetch) {
      const outcome = await opts.startFetch(start).catch(error => {
        // A failed database commit can leave an already-started transport in flight.
        if (response) controller.abort();
        throw error;
      });
      if (outcome !== 'started') return {
        ok: false, latencyMs: now() - started, errorClass: 'cancelled', httpStatus: null,
        message: '未启动请求', startSkipped: outcome,
      };
    } else if (!start()) {
      return {
        ok: false, latencyMs: now() - started, errorClass: 'cancelled', httpStatus: null,
        message: '未启动请求', startSkipped: 'aborted',
      };
    }
    const res = await response!;
    const declaredLength = Number(res.headers?.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
      return { ok: false, latencyMs: now() - started, errorClass: 'response_parse', httpStatus: res.status, message: '响应体超过大小上限' };
    }
    const text = await res.text();
    const latencyMs = now() - started;
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
      return { ok: false, latencyMs, errorClass: 'response_parse', httpStatus: res.status, message: '响应体超过大小上限' };
    }

    if (res.status < 200 || res.status >= 300) {
      return { ok: false, latencyMs, ...classifyHttpError(res.status, text, secrets) };
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        latencyMs,
        errorClass: 'response_parse',
        httpStatus: res.status,
        message: '响应不是合法 JSON',
      };
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      return { ok: false, latencyMs, errorClass: 'response_parse', httpStatus: res.status, message: '响应不是对象' };
    }
    const j = json as {
      model?: unknown;
      usage?: unknown;
      choices?: { message?: { content?: unknown }; finish_reason?: unknown }[];
    };
    const choice = Array.isArray(j.choices) ? j.choices[0] : undefined;
    const content = choice?.message?.content;
    if (typeof content !== 'string') {
      return {
        ok: false,
        latencyMs,
        errorClass: 'response_parse',
        httpStatus: res.status,
        message: '响应缺少 choices[0].message.content',
      };
    }
    return {
      ok: true,
      httpStatus: res.status,
      model: typeof j.model === 'string' ? j.model : null,
      finishReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : null,
      content,
      usage: parseUsage(j.usage),
      latencyMs,
    };
  } catch (err) {
    return { ok: false, latencyMs: now() - started, ...classifyThrown(err, ctx, secrets) };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onExternalAbort);
  }
}
