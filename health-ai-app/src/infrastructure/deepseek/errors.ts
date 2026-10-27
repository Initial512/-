/**
 * DeepSeek HTTP / 网络错误分类（TDD §3.3）。
 * 状态码语义参考 DeepSeek 官方错误码：400 格式错误、401 认证失败、402 余额不足、
 * 422 参数错误、429 速率限制、500 服务器故障、503 服务繁忙。
 */
import type { ErrorClass } from '../../domain/jobs/jobPolicy.ts';
import { redactSecrets, truncate } from '../logging/redact.ts';

export interface ClassifiedError {
  errorClass: ErrorClass;
  httpStatus: number | null;
  /** 已脱敏、已截断，可安全落库/显示 */
  message: string;
}

export function classifyHttpStatus(status: number): ErrorClass {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'insufficient_balance';
  if (status === 413) return 'payload_too_large';
  if (status === 422) return 'invalid_params';
  if (status === 429) return 'rate_limited';
  if (status === 400) return 'bad_request';
  if (status >= 500) return 'server';
  return 'unknown';
}

/** 从错误响应体中提取 message 字段（不回显整个响应体） */
export function extractApiErrorMessage(bodyText: string): string {
  try {
    const parsed: unknown = JSON.parse(bodyText);
    if (parsed && typeof parsed === 'object' && 'error' in parsed) {
      const err = (parsed as { error?: { message?: unknown } }).error;
      if (err && typeof err.message === 'string') return err.message;
    }
  } catch {
    // 非 JSON 响应体
  }
  return bodyText;
}

export function safeMessage(raw: string, secrets: readonly string[] = []): string {
  return truncate(redactSecrets(raw, secrets), 300);
}

export function classifyHttpError(
  status: number,
  bodyText: string,
  secrets: readonly string[] = [],
): ClassifiedError {
  return {
    errorClass: classifyHttpStatus(status),
    httpStatus: status,
    message: safeMessage(extractApiErrorMessage(bodyText), secrets),
  };
}

export function classifyThrown(
  err: unknown,
  ctx: { timedOut: boolean; cancelled: boolean },
  secrets: readonly string[] = [],
): ClassifiedError {
  if (ctx.cancelled) return { errorClass: 'cancelled', httpStatus: null, message: '用户取消' };
  if (ctx.timedOut) return { errorClass: 'timeout', httpStatus: null, message: '请求超时' };
  const msg = err instanceof Error ? err.message : String(err);
  // RN fetch 断网时抛 TypeError: Network request failed
  return { errorClass: 'network', httpStatus: null, message: safeMessage(msg, secrets) };
}
