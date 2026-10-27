/**
 * 识别任务调度器：在 App 启动 / 回到前台 / 网络恢复 / 手动触发时运行。
 * 不依赖后台精确定时；任务状态全部持久化在 SQLite 中，可随时中断与恢复。
 */
import { decideAfterFailure, PROCESSING_LEASE_MS, type ErrorClass } from '../domain/jobs/jobPolicy.ts';
import { callDeepSeekChat } from '../infrastructure/deepseek/client.ts';
import { PROMPT_VERSION, UPLOAD_MAX_BASE64_CHARS } from '../infrastructure/deepseek/config.ts';
import { parseFoodRecognition } from '../infrastructure/deepseek/foodRecognition.ts';
import { buildVisionRequestBody, type ChatCompletionBody } from '../infrastructure/deepseek/visionRequest.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { redactSecrets, truncate } from '../infrastructure/logging/redact.ts';
import {
  claimNextJob,
  completeJob,
  failJob,
  getKeyPauseReason,
  markPhotoMissing,
  recoverInterruptedJobs,
  setKeyPauseReason,
  type ClaimedJob,
} from '../infrastructure/persistence/mealRepository.ts';
import type { AppDeps } from './deps.ts';

export interface RunOptions {
  signal?: AbortSignal;
  jsonMode?: boolean;
  timeoutMs?: number;
  maxJobs?: number;
}

export type RunStopReason = 'done' | 'no_key' | 'key_paused' | 'offline' | 'cancelled' | 'network_error' | 'busy';

export interface RunSummary {
  stopReason: RunStopReason;
  processed: number;
  completed: number;
  failed: number;
  discarded: number;
}

type JobOutcome = { kind: 'completed' | 'failed' | 'discarded'; errorClass?: ErrorClass; pauseKey?: boolean };

let activeRun: Promise<RunSummary> | null = null;

export function runPendingJobs(deps: AppDeps, opts: RunOptions = {}): Promise<RunSummary> {
  if (activeRun) return activeRun.then(() => ({ ...emptySummary(), stopReason: 'busy' as const }));
  activeRun = doRun(deps, opts).finally(() => {
    activeRun = null;
  });
  return activeRun;
}

function emptySummary(): RunSummary {
  return { stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 };
}

async function doRun(deps: AppDeps, opts: RunOptions): Promise<RunSummary> {
  const s = emptySummary();
  const recovered = await recoverInterruptedJobs(deps.db, deps.now(), PROCESSING_LEASE_MS);
  if (recovered > 0) logger.warn('jobs.recovered_interrupted', { count: recovered });

  const apiKey = await deps.keys.load();
  if (!apiKey) return { ...s, stopReason: 'no_key' };
  const paused = await getKeyPauseReason(deps.db);
  if (paused) return { ...s, stopReason: 'key_paused' };
  if (!(await deps.isOnline())) return { ...s, stopReason: 'offline' };

  const maxJobs = opts.maxJobs ?? 10;
  while (s.processed < maxJobs) {
    if (opts.signal?.aborted) return { ...s, stopReason: 'cancelled' };
    const job = await claimNextJob(deps.db, deps.now());
    if (!job) break;
    s.processed += 1;
    const out = await processJob(deps, job, apiKey, opts);
    if (out.kind === 'completed') s.completed += 1;
    else if (out.kind === 'failed') s.failed += 1;
    else s.discarded += 1;

    if (out.pauseKey) {
      await setKeyPauseReason(deps.db, out.errorClass ?? 'auth');
      return { ...s, stopReason: 'key_paused' };
    }
    if (out.errorClass === 'cancelled') return { ...s, stopReason: 'cancelled' };
    // 断网/超时时停止本轮，避免连续消耗其他任务的重试次数
    if (out.errorClass === 'network' || out.errorClass === 'timeout') return { ...s, stopReason: 'network_error' };
  }
  return s;
}

async function fail(
  deps: AppDeps,
  job: ClaimedJob,
  errorClass: ErrorClass,
  message: string,
  extra: {
    httpStatus?: number | null;
    latencyMs?: number | null;
    rawContentExcerpt?: string | null;
    promptTokens?: number | null;
    completionTokens?: number | null;
    totalTokens?: number | null;
  } = {},
): Promise<JobOutcome> {
  const now = deps.now();
  const decision = decideAfterFailure(errorClass, job.attempts, now);
  const committed = await failJob(deps.db, {
    jobId: job.jobId,
    now,
    decision,
    errorClass,
    message,
    httpStatus: extra.httpStatus ?? null,
    latencyMs: extra.latencyMs ?? null,
    rawContentExcerpt: extra.rawContentExcerpt ?? null,
    promptTokens: extra.promptTokens ?? null,
    completionTokens: extra.completionTokens ?? null,
    totalTokens: extra.totalTokens ?? null,
  });
  logger.warn('job.failed', {
    jobId: job.jobId,
    errorClass,
    httpStatus: extra.httpStatus ?? null,
    next: decision.state,
    attempts: decision.attempts,
    committed,
  });
  if (committed === 'discarded') return { kind: 'discarded', errorClass };
  return { kind: 'failed', errorClass, pauseKey: decision.pauseKey };
}

async function processJob(deps: AppDeps, job: ClaimedJob, apiKey: string, opts: RunOptions): Promise<JobOutcome> {
  if (!(await deps.files.exists(job.relativePath))) {
    await markPhotoMissing(deps.db, job.photoId);
    return fail(deps, job, 'photo_missing', '本地照片文件不存在');
  }

  let base64: string;
  try {
    const prepared = await deps.prepareImage(deps.files.toUri(job.relativePath));
    base64 = prepared.base64;
  } catch (e) {
    return fail(deps, job, 'photo_unreadable', truncate(e instanceof Error ? e.message : '图片无法解码', 200));
  }
  if (base64.length > UPLOAD_MAX_BASE64_CHARS) {
    return fail(deps, job, 'payload_too_large', `压缩后仍有 ${base64.length} 字符`);
  }

  let body: ChatCompletionBody;
  try {
    body = buildVisionRequestBody({ base64Jpeg: base64, jsonMode: opts.jsonMode ?? false });
  } catch (e) {
    return fail(deps, job, 'photo_unreadable', e instanceof Error ? e.message : '请求构造失败');
  }

  logger.info('deepseek.request', { jobId: job.jobId, attempt: job.attempts, b64Chars: base64.length, promptVersion: PROMPT_VERSION });
  const res = await callDeepSeekChat({
    apiKey,
    body,
    fetchImpl: deps.fetchImpl,
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    now: deps.now,
  });

  if (!res.ok) {
    return fail(deps, job, res.errorClass, res.message, { httpStatus: res.httpStatus, latencyMs: res.latencyMs });
  }

  logger.info('deepseek.response', {
    jobId: job.jobId,
    httpStatus: res.httpStatus,
    model: res.model,
    finishReason: res.finishReason,
    totalTokens: res.usage?.totalTokens ?? null,
    latencyMs: res.latencyMs,
  });

  const parsed = parseFoodRecognition(res.content);
  if (!parsed.ok) {
    return fail(deps, job, 'response_parse', parsed.reason, {
      httpStatus: res.httpStatus,
      latencyMs: res.latencyMs,
      rawContentExcerpt: truncate(redactSecrets(res.content, [apiKey]), 2000),
      promptTokens: res.usage?.promptTokens ?? null,
      completionTokens: res.usage?.completionTokens ?? null,
      totalTokens: res.usage?.totalTokens ?? null,
    });
  }

  const outcome = await completeJob(deps.db, {
    jobId: job.jobId,
    now: deps.now(),
    httpStatus: res.httpStatus,
    model: res.model,
    finishReason: res.finishReason,
    promptTokens: res.usage?.promptTokens ?? null,
    completionTokens: res.usage?.completionTokens ?? null,
    totalTokens: res.usage?.totalTokens ?? null,
    latencyMs: res.latencyMs,
    resultJson: JSON.stringify(parsed.value),
  });
  if (outcome === 'discarded') {
    logger.warn('job.late_result_discarded', { jobId: job.jobId });
    return { kind: 'discarded' };
  }
  return { kind: 'completed' };
}
