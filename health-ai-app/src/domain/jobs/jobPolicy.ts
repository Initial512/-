/**
 * AIJob 状态机与重试策略（纯函数，无 RN 依赖，可在 Node 中单测）。
 * 对应 TDD §3.3 / §4.3、PRD §6.2 / §8。
 */

export type JobState =
  | 'queued'
  | 'processing'
  | 'retry_wait'
  | 'completed'
  | 'failed_final'
  | 'cancelled';

export type ErrorClass =
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'rate_limited'
  | 'server'
  | 'auth'
  | 'insufficient_balance'
  | 'bad_request'
  | 'transport_blocked'
  | 'invalid_params'
  | 'response_parse'
  | 'photo_missing'
  | 'photo_unreadable'
  | 'payload_too_large'
  | 'unknown';

/** 首次 + 2 次重试 */
export const MAX_ATTEMPTS = 3;
/** processing 租约：超过该时长视为进程被杀/卡死，可恢复为 queued */
export const PROCESSING_LEASE_MS = 3 * 60 * 1000;
const BASE_BACKOFF_MS = 30 * 1000;
const MAX_BACKOFF_MS = 30 * 60 * 1000;

export interface ErrorTraits {
  /** 是否可在退避后自动重试 */
  retryable: boolean;
  /** 是否属于 Key/账户问题：暂停该 Key 的全部自动调用，直到用户修复 */
  pausesKey: boolean;
  /** 本次尝试是否计入重试次数（用户主动取消、Key 被暂停不计） */
  countsAttempt: boolean;
}

const TRAITS: Record<ErrorClass, ErrorTraits> = {
  network: { retryable: true, pausesKey: false, countsAttempt: true },
  timeout: { retryable: true, pausesKey: false, countsAttempt: true },
  rate_limited: { retryable: true, pausesKey: false, countsAttempt: true },
  server: { retryable: true, pausesKey: false, countsAttempt: true },
  cancelled: { retryable: true, pausesKey: false, countsAttempt: false },
  auth: { retryable: false, pausesKey: true, countsAttempt: false },
  insufficient_balance: { retryable: false, pausesKey: true, countsAttempt: false },
  bad_request: { retryable: false, pausesKey: false, countsAttempt: true },
  transport_blocked: { retryable: false, pausesKey: false, countsAttempt: false },
  invalid_params: { retryable: false, pausesKey: false, countsAttempt: true },
  response_parse: { retryable: false, pausesKey: false, countsAttempt: true },
  photo_missing: { retryable: false, pausesKey: false, countsAttempt: true },
  photo_unreadable: { retryable: false, pausesKey: false, countsAttempt: true },
  payload_too_large: { retryable: false, pausesKey: false, countsAttempt: true },
  unknown: { retryable: true, pausesKey: false, countsAttempt: true },
};

export function errorTraits(errorClass: ErrorClass): ErrorTraits {
  return TRAITS[errorClass];
}

/** 指数退避：30s, 120s, 480s ... 上限 30 分钟。attempt 从 1 开始。 */
export function backoffMs(attempt: number): number {
  const exp = Math.max(0, attempt - 1);
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 4 ** exp);
}

export interface FailureDecision {
  state: Extract<JobState, 'retry_wait' | 'failed_final' | 'queued'>;
  /** 写回数据库的 attempts（取消/Key 暂停时回退本次计数） */
  attempts: number;
  nextAttemptAt: number | null;
  pauseKey: boolean;
}

/**
 * 根据错误类型与已尝试次数（含本次）决定任务下一个状态。
 * attemptsIncludingThis：claim 时已 +1 后的值。
 */
export function decideAfterFailure(
  errorClass: ErrorClass,
  attemptsIncludingThis: number,
  now: number,
): FailureDecision {
  const t = TRAITS[errorClass];
  const attempts = t.countsAttempt ? attemptsIncludingThis : Math.max(0, attemptsIncludingThis - 1);

  if (t.pausesKey) {
    // 不重复扣费：任务保持可运行，但调度器会因 Key 暂停而跳过
    return { state: 'queued', attempts, nextAttemptAt: now, pauseKey: true };
  }
  if (errorClass === 'cancelled') {
    return { state: 'queued', attempts, nextAttemptAt: now, pauseKey: false };
  }
  if (t.retryable && attempts < MAX_ATTEMPTS) {
    return {
      state: 'retry_wait',
      attempts,
      nextAttemptAt: now + backoffMs(attempts),
      pauseKey: false,
    };
  }
  return { state: 'failed_final', attempts, nextAttemptAt: null, pauseKey: false };
}

const ALLOWED: Record<JobState, readonly JobState[]> = {
  queued: ['processing', 'cancelled'],
  processing: ['completed', 'retry_wait', 'failed_final', 'queued', 'cancelled'],
  retry_wait: ['processing', 'queued', 'cancelled'],
  completed: [],
  failed_final: ['cancelled'],
  cancelled: [],
};

export function canTransition(from: JobState, to: JobState): boolean {
  return ALLOWED[from].includes(to);
}
