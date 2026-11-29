import { estimateRecognizedMeal } from '../domain/recognition/portionValidation.ts';
import { isMaintenanceActive, withLocalActivity } from '../infrastructure/maintenanceLock.ts';
/**
 * 识别任务调度器：在 App 启动 / 回到前台 / 网络恢复 / 手动触发时运行。
 * 不依赖后台精确定时；任务状态全部持久化在 SQLite 中，可随时中断与恢复。
 */
import { decideAfterFailure, MAX_ATTEMPTS, PROCESSING_LEASE_MS, type ErrorClass } from '../domain/jobs/jobPolicy.ts';
import { isSingleRequestTestMode } from '../config/featureFlags.ts';
import { callDeepSeekChat, type DeepSeekSuccess } from '../infrastructure/deepseek/client.ts';
import { PROMPT_VERSION, UPLOAD_MAX_BASE64_CHARS } from '../infrastructure/deepseek/config.ts';
import { parseFoodRecognition } from '../infrastructure/deepseek/foodRecognition.ts';
import { buildVisionRequestBody, type ChatCompletionBody } from '../infrastructure/deepseek/visionRequest.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { redactSecrets, truncate } from '../infrastructure/logging/redact.ts';
import {
  claimNextJob,
  authorizeJobs,
  completeJob,
  failJob,
  getJobState,
  gatewayPendingJobs,
  hasGatewayOperation,
  noteGatewayPending,
  getKeyPauseReason,
  markPhotoMissing,
  markDeliveryUncertain,
  markRequestNotSent,
  requeueUnsentJob,
  reserveRequest,
  resumeGatewayOperation,
  recoverInterruptedJobs,
  releaseReservedRequest,
  startReservedMealRequest,
  setKeyPauseReason,
  clearGatewayOperation,
  type ClaimedJob,
} from '../infrastructure/persistence/mealRepository.ts';
import { AccountError } from './accounts/api.ts';
import { classifyGatewayRejection, type GatewayRejection, type VisionStatus } from './accounts/visionGateway.ts';
import type { AppDeps } from './deps.ts';
import { withKeyGate } from './keyGate.ts';
import { acceptPendingAppend } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { createPollBackoff, readPollBeforeDeadline, waitForPoll, waitForPollingForeground } from './gatewayPolling.ts';

export interface RunOptions {
  trigger?: string;
  targetJobId?: string;
  localOnly?: boolean;
  signal?: AbortSignal;
  jsonMode?: boolean;
  timeoutMs?: number;
  maxJobs?: number;
  /** Called only after SQLite job state has actually changed. 带上餐食 id，界面只刷新受影响的那一页。 */
  onRecordsChanged?: (mealId?: string, stage?: 'started' | 'settled') => void;
  /** 加照片识别完成后，把识别出的食物直接并入这一餐（App 打开）。关掉时结果留作「待确认新增食物」。 */
  acceptAppendFoods?: boolean;
  /**
   * 测试专用覆盖：不设置时由构建期 SINGLE_REQUEST_TEST_MODE 决定。
   * 仅用于 Node 测试同时验证开启/关闭两种行为，界面与生产调度不暴露此参数。
   */
  singleRequest?: boolean;
}

export type RunStopReason = 'done' | 'no_key' | 'key_paused' | 'offline' | 'cancelled' | 'network_error' | 'busy' | 'configuration_unknown' | 'transport_blocked' | 'local_error';

export interface RunSummary {
  stopReason: RunStopReason;
  processed: number;
  completed: number;
  failed: number;
  discarded: number;
}

type JobOutcome = { kind: 'completed' | 'failed' | 'discarded'; errorClass?: ErrorClass; pauseKey?: boolean; stopQueue?: 'transport_blocked' | 'local_error' };

/**
 * 进程内的串行调度：同一时刻只有一轮在执行（activeRun），其余排在 tail 之后依次执行。
 * - 定向任务（targetJobId）各自排队、各自返回自己的结果；同一 jobId 排队或执行中时合并为同一个 Promise，不会重复发送。
 * - 非定向运行保持原语义：执行中再次触发只登记一次补跑（rerunRequested），并共享同一个 Promise。
 * 排队只存在于内存；任务本身已在 SQLite 中，进程被杀后仍是 queued，由用户主动重试，不在后台自动补发。
 */
const jobControllers = new Map<string, { mealId: string; controller: AbortController }>();

export function abortMealJobs(mealId: string): void {
  for (const entry of jobControllers.values()) if (entry.mealId === mealId) entry.controller.abort();
}

export function abortAllJobs(): void {
  for (const entry of jobControllers.values()) entry.controller.abort();
}

let activeRun: Promise<RunSummary> | null = null;
let rerunRequested = false;
let tail: Promise<unknown> = Promise.resolve();
const targetRuns = new Map<string, Promise<RunSummary>>();
let untargetedRun: Promise<RunSummary> | null = null;

/** 同一 JS 进程中已有识别请求（或已排队的定向任务）时，界面重建不能把它当成进程中断。 */
export function isQueueRunActive(): boolean {
  return activeRun !== null || targetRuns.size > 0 || untargetedRun !== null;
}

export function runPendingJobs(deps: AppDeps, opts: RunOptions = {}): Promise<RunSummary> {
  if (isMaintenanceActive()) return Promise.resolve({ ...emptySummary(), stopReason: 'busy' });
  if (opts.localOnly && !deps.visionGateway) return withLocalActivity(async () => {
    if (!isQueueRunActive() && await recoverInterruptedJobs(deps.db, deps.now(), PROCESSING_LEASE_MS)) notifyRecordsChanged(opts);
    return emptySummary();
  });
  const targetJobId = opts.targetJobId;
  if (targetJobId) {
    const pending = targetRuns.get(targetJobId);
    if (pending) return pending;
    const run: Promise<RunSummary> = enqueue(() => executeRun(deps, opts), () => { if (targetRuns.get(targetJobId) === run) targetRuns.delete(targetJobId); });
    targetRuns.set(targetJobId, run);
    return run;
  }
  if (untargetedRun) { rerunRequested = true; return untargetedRun; }
  const run: Promise<RunSummary> = enqueue(() => executeRun(deps, opts), () => { if (untargetedRun === run) untargetedRun = null; });
  untargetedRun = run;
  return run;
}

/**
 * 排到当前尾部之后执行；前一轮失败或抛错都不会阻塞后面的任务。
 * settle 在本轮结果交给调用方之前同步执行，保证调用方随后再次触发（如手动重试）时不会拿到已结束的旧 Promise。
 */
function enqueue(work: () => Promise<RunSummary>, settle: () => void): Promise<RunSummary> {
  const run = tail.then(() => {
    if (isMaintenanceActive()) { settle(); return { ...emptySummary(), stopReason: 'busy' as const }; }
    let started: Promise<RunSummary>;
    try { started = withLocalActivity(work); } catch (error) { settle(); throw error; }
    activeRun = started.finally(() => { activeRun = null; settle(); });
    return activeRun;
  });
  tail = run.catch(() => undefined);
  return run;
}

function executeRun(deps: AppDeps, opts: RunOptions): Promise<RunSummary> {
  return (async () => {
    const total = emptySummary();
    // 排队期间已被取消：不授权、不发送。
    if (opts.signal?.aborted) return { ...total, stopReason: 'cancelled' as const };
    const permit = deps.recovery ? await deps.recovery.permit(opts.trigger ?? 'automatic') : { check: async () => true };
    // 无目标的托管恢复只读取已持久化 operationId；配置未知时，定向提交及其授权/预留仍必须被阻止。
    const readOnlyGatewayRecovery = !!deps.visionGateway && !opts.targetJobId;
    if (!permit && !readOnlyGatewayRecovery) return { ...total, stopReason: 'configuration_unknown' as const };
    do {
      if (!opts.targetJobId) rerunRequested = false;
      const round = await doRun(deps, opts, permit?.check ?? (async () => false));
      total.processed += round.processed;
      total.completed += round.completed;
      total.failed += round.failed;
      total.discarded += round.discarded;
      total.stopReason = round.stopReason;
      if (opts.signal?.aborted) break;
      // 运行中出现的新触发保留一次补跑机会，即使上一轮因网络/暂停提前退出。
      if (round.stopReason !== 'done') { if (!opts.targetJobId && rerunRequested) continue; break; }
      // 托管恢复在 runGateway 内按游标扫完；不确定任务仍保留待查，不能按处理数反复补跑同一批。
      if (!opts.targetJobId && !deps.visionGateway && round.processed >= (opts.maxJobs ?? 10)) rerunRequested = true;
    } while (!opts.targetJobId && rerunRequested && !isMaintenanceActive());
    return total;
  })();
}

function emptySummary(): RunSummary {
  return { stopReason: 'done', processed: 0, completed: 0, failed: 0, discarded: 0 };
}

async function doRun(deps: AppDeps, opts: RunOptions, checkConfiguration: () => Promise<boolean>): Promise<RunSummary> {
  const s = emptySummary();
  const recovered = await recoverInterruptedJobs(deps.db, deps.now(), PROCESSING_LEASE_MS);
  if (recovered > 0) {
    logger.warn('jobs.recovered_interrupted', { count: recovered });
    notifyRecordsChanged(opts);
  }

  if (deps.visionGateway) return runGateway(deps, opts, checkConfiguration);
  const { key: apiKey, instance } = await deps.keys.loadVerified();
  if (opts.targetJobId && !instance) return { ...s, stopReason: 'no_key' };
  if (!apiKey) return { ...s, stopReason: 'no_key' };
  const paused = await getKeyPauseReason(deps.db);
  if (paused) return { ...s, stopReason: 'key_paused' };
  // 「发送前 Key 仍是同一个」由 claimNextJob / reserveRequest 的 validate 与 consent.key_instance_id 保证。
  if (!instance) return { ...s, stopReason: 'key_paused' };
  if (!(await deps.isOnline())) return { ...s, stopReason: 'offline' };

  if (opts.targetJobId) {
    // 任务级幂等：已完成或正在处理的任务不再授权、不再发送（重复触发同一 jobId 时只入账一次）。
    const current = await getJobState(deps.db, opts.targetJobId);
    if (current === 'completed' || current === 'processing') return s;
    const authorized = await withKeyGate(async () => {
      if (await deps.keys.verifiedInstance() !== instance) return false;
      await authorizeJobs(deps.db, [opts.targetJobId!], instance, deps.now(), 'manual', 1);
      return true;
    });
    if (!authorized) return { ...s, stopReason: 'key_paused' };
  }
  const keyMatches = async () => {
    const current = await deps.keys.loadVerified();
    return current.instance === instance && current.key === apiKey;
  };
  const maxJobs = opts.targetJobId ? 1 : opts.maxJobs ?? 10;
  const singleRequest = !!opts.targetJobId || isSingleRequestTestMode() || opts.singleRequest === true;
  while (s.processed < maxJobs && !isMaintenanceActive()) {
    if (opts.signal?.aborted) return { ...s, stopReason: 'cancelled' };
    if (!(await checkConfiguration())) return { ...s, stopReason: 'configuration_unknown' };
    const online = await deps.isOnline();
    if (!online) return { ...s, stopReason: 'offline' };
    const job = await withKeyGate(() => claimNextJob(deps.db, deps.now(), instance, online, async () =>
      await deps.isOnline() && await keyMatches() && !isMaintenanceActive(), PROMPT_VERSION, opts.targetJobId));
    if (!job) break;
    s.processed += 1;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (opts.signal?.aborted) abort();
    else opts.signal?.addEventListener('abort', abort, { once: true });
    jobControllers.set(job.jobId, { mealId: job.mealId, controller });
    const delivery = { sent: false };
    let out: JobOutcome;
    try {
      notifyRecordsChanged(opts, job.mealId, 'started');
      out = await processJob(deps, job, apiKey, instance, { ...opts, signal: controller.signal }, checkConfiguration, singleRequest, keyMatches, delivery);
    } catch {
      // Immediately settle unexpected local failures; never replay a possibly paid request.
      if (delivery.sent) await markDeliveryUncertain(deps.db, job.jobId, deps.now());
      else await requeueUnsentJob(deps.db, job.jobId, deps.now());
      logger.warn('job.unexpected_failure', { jobId: job.jobId, possiblySent: delivery.sent });
      out = { kind: 'failed', stopQueue: 'local_error' };
    } finally {
      opts.signal?.removeEventListener('abort', abort);
      jobControllers.delete(job.jobId);
    }
    notifyRecordsChanged(opts, job.mealId);
    if (out.kind === 'completed') s.completed += 1;
    else if (out.kind === 'failed') s.failed += 1;
    else s.discarded += 1;

    if (out.pauseKey) {
      await setKeyPauseReason(deps.db, out.errorClass ?? 'auth');
      return { ...s, stopReason: 'key_paused' };
    }
    if (out.stopQueue) return { ...s, stopReason: out.stopQueue };
    if (out.errorClass === 'cancelled') return { ...s, stopReason: 'cancelled' };
    // 断网/超时时停止本轮，避免连续消耗其他任务的重试次数
    if (out.errorClass === 'network' || out.errorClass === 'timeout') return { ...s, stopReason: 'network_error' };
  }
  return s;
}

function notifyRecordsChanged(opts: RunOptions, mealId?: string, stage: 'started' | 'settled' = 'settled'): void {
  try { opts.onRecordsChanged?.(mealId, stage); } catch { /* UI refresh failures must not alter queue outcomes. */ }
}

async function fail(
  deps: AppDeps,
  job: Pick<ClaimedJob, 'jobId' | 'attempts'>,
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
  singleRequest = false,
): Promise<JobOutcome> {
  const now = deps.now();
  const decision = decideAfterFailure(errorClass, job.attempts, now, singleRequest ? 1 : MAX_ATTEMPTS);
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

/** 服务器明确拒绝、没有建立任务时：不自动重试，不计次数；清掉本机操作标记，用户稍后可用同一任务重试。 */
const GATEWAY_REJECTION: Record<GatewayRejection, [ErrorClass, string]> = {
  sign_in: ['auth', '登录已失效，请重新登录后再识别，本次未提交'],
  quota: ['insufficient_balance', '识别额度不足，本次未提交，请稍后再试'],
  rate_limited: ['rate_limited', '提交太频繁，本次未提交，请稍后再试'],
  service_unavailable: ['server', 'AI 识别服务暂不可用，本次未提交，请稍后重试'],
  rejected: ['bad_request', '服务器未接受这次识别，本次未提交'],
};
async function failGatewayRejection(deps: AppDeps, job: Pick<ClaimedJob, 'jobId' | 'attempts'>, rejection: GatewayRejection, httpStatus: number): Promise<void> {
  const [errorClass, message] = GATEWAY_REJECTION[rejection];
  await failJob(deps.db, { jobId: job.jobId, now: deps.now(), errorClass, message, httpStatus, latencyMs: null, rawContentExcerpt: null,
    decision: { state: 'failed_final', attempts: Math.max(0, job.attempts - 1), nextAttemptAt: null, pauseKey: false } });
  await clearGatewayOperation(deps.db, job.jobId);
  logger.warn('job.gateway_rejected', { jobId: job.jobId, errorClass, httpStatus });
}

async function processJob(deps: AppDeps, job: ClaimedJob, apiKey: string, instance: string, opts: RunOptions, configurationCheck: () => Promise<boolean>, singleRequest: boolean, keyMatches: () => Promise<boolean>, delivery: { sent: boolean }): Promise<JobOutcome> {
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
    body = buildVisionRequestBody({ base64Jpeg: base64, userDescription: job.userDescription, jsonMode: opts.jsonMode ?? false });
  } catch (e) {
    return fail(deps, job, 'photo_unreadable', e instanceof Error ? e.message : '请求构造失败');
  }

  return withKeyGate(async () => {
  if (!(await configurationCheck())) return fail(deps, job, 'cancelled', '配置状态未确认，未发送请求');
  if (opts.signal?.aborted || !(await reserveRequest(deps.db, job.jobId, instance, deps.now(), true, async () =>
    !opts.signal?.aborted && await deps.isOnline() && await keyMatches() && !isMaintenanceActive(), singleRequest))) {
    return fail(deps, job, 'cancelled', '未发送请求：授权或运行条件已变化');
  }
  if (!(await configurationCheck()) || isMaintenanceActive()) {
    await deps.db.transaction(async (tx) => { await releaseReservedRequest(tx, job.jobId, deps.now()); });
    return fail(deps, job, 'cancelled', '配置发生变化，未发送请求');
  }
  const res = await callDeepSeekChat({
    apiKey,
    body,
    fetchImpl: deps.fetchImpl,
    startFetch: async start => {
      let invoked = false;
      try {
        return await startReservedMealRequest(deps.db, job.jobId, deps.now, () => {
          invoked = !isMaintenanceActive() && start();
          delivery.sent = invoked;
          if (invoked) logger.info('deepseek.request', {
            jobId: job.jobId, attempt: job.attempts, b64Chars: base64.length, promptVersion: PROMPT_VERSION,
          });
          return invoked;
        });
      } catch (error) {
        // A commit error after invocation cannot establish that the request was never sent.
        if (invoked) throw error;
        await deps.db.transaction(async tx => { await releaseReservedRequest(tx, job.jobId, deps.now()); });
        logger.warn('job.request_start_check_failed', { jobId: job.jobId });
        return 'aborted';
      }
    },
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    now: deps.now,
  });

  if (opts.signal?.aborted && delivery.sent) {
    await markDeliveryUncertain(deps.db, job.jobId, deps.now(), 'cancelled');
    if (await getJobState(deps.db, job.jobId) === 'cancelled') return { kind: 'discarded' };
    return { kind: 'failed', errorClass: 'cancelled' };
  }

  if (!res.ok) {
    if (res.startSkipped === 'inactive') return { kind: 'discarded' };
    if (res.startSkipped === 'aborted') return fail(deps, job, 'cancelled', '未发送请求：启动条件已变化');
    if (res.transportBlocked) {
      await markRequestNotSent(deps.db, job.jobId, deps.now(), `${res.message}，未发送。`);
      return { kind: 'failed', errorClass: 'transport_blocked', stopQueue: 'transport_blocked' };
    }
    if (res.httpStatus === null) {
      await markDeliveryUncertain(deps.db, job.jobId, deps.now(), res.errorClass);
      return { kind: 'failed', errorClass: res.errorClass };
    }
    return fail(deps, job, res.errorClass, res.message, { httpStatus: res.httpStatus, latencyMs: res.latencyMs }, singleRequest);
  }

  logger.info('deepseek.response', {
    jobId: job.jobId,
    httpStatus: res.httpStatus,
    model: res.model,
    finishReason: res.finishReason,
    totalTokens: res.usage?.totalTokens ?? null,
    latencyMs: res.latencyMs,
  });

  return acceptRecognition(deps, job, opts, res, apiKey);
  });
}

type ResultJob = Pick<ClaimedJob, 'jobId' | 'mealId' | 'attempts' | 'isAppend' | 'userDescription'>;

async function acceptRecognition(deps: AppDeps, job: ResultJob, opts: RunOptions, res: DeepSeekSuccess, apiKey?: string): Promise<JobOutcome> {
  const secrets = apiKey ? [apiKey] : [];
  if (res.finishReason === 'length') {
    return fail(deps, job, 'response_parse', 'AI 响应达到长度上限，结果不完整；未采用被截断的部分结果', {
      httpStatus: res.httpStatus,
      latencyMs: res.latencyMs,
      rawContentExcerpt: truncate(redactSecrets(res.content, secrets), 2000),
      promptTokens: res.usage?.promptTokens ?? null,
      completionTokens: res.usage?.completionTokens ?? null,
      totalTokens: res.usage?.totalTokens ?? null,
    });
  }

  const parsed = parseFoodRecognition(res.content, { requirePortion: true });
  if (!parsed.ok) {
    return fail(deps, job, 'response_parse', parsed.reason, {
      httpStatus: res.httpStatus,
      latencyMs: res.latencyMs,
      rawContentExcerpt: truncate(redactSecrets(res.content, secrets), 2000),
      promptTokens: res.usage?.promptTokens ?? null,
      completionTokens: res.usage?.completionTokens ?? null,
      totalTokens: res.usage?.totalTokens ?? null,
    });
  }

  const recognition = estimateRecognizedMeal(parsed.value);
  if (recognition.food_items.some((food) => food.kcal === null || food.protein_g === null || food.fat_g === null || food.carbs_g === null)) {
    return fail(deps, job, 'response_parse', '识别结果缺少每项食物的营养估算', {
      httpStatus: res.httpStatus, latencyMs: res.latencyMs,
      rawContentExcerpt: truncate(redactSecrets(res.content, secrets), 2000),
      promptTokens: res.usage?.promptTokens ?? null,
      completionTokens: res.usage?.completionTokens ?? null,
      totalTokens: res.usage?.totalTokens ?? null,
    });
  }
  if ((job.userDescription || job.isAppend) && (recognition.unreliable_image || recognition.food_items.length === 0)) {
    return fail(deps, job, 'response_parse', job.isAppend ? '照片已加入，更新失败，沿用上次结果' : '补充线索下没有得到可靠的食物营养结果，已保留原识别', {
      httpStatus: res.httpStatus, latencyMs: res.latencyMs,
      rawContentExcerpt: truncate(redactSecrets(res.content, secrets), 2000),
      promptTokens: res.usage?.promptTokens ?? null,
      completionTokens: res.usage?.completionTokens ?? null,
      totalTokens: res.usage?.totalTokens ?? null,
    });
  }

  let outcome: Awaited<ReturnType<typeof completeJob>>;
  try {
    outcome = await completeJob(deps.db, {
      jobId: job.jobId,
      now: deps.now(),
      httpStatus: res.httpStatus,
      model: res.model,
      finishReason: res.finishReason,
      promptTokens: res.usage?.promptTokens ?? null,
      completionTokens: res.usage?.completionTokens ?? null,
      totalTokens: res.usage?.totalTokens ?? null,
      latencyMs: res.latencyMs,
      resultJson: JSON.stringify(recognition),
      autoApply: !!opts.targetJobId || !!deps.visionGateway,
    });
  } catch {
    // The provider already responded. A local write error must not trigger another paid request.
    return fail(deps, job, 'result_save', '识别结果未能保存到本机', {
      httpStatus: res.httpStatus, latencyMs: res.latencyMs,
      promptTokens: res.usage?.promptTokens ?? null,
      completionTokens: res.usage?.completionTokens ?? null,
      totalTokens: res.usage?.totalTokens ?? null,
    });
  }
  if (outcome === 'discarded') {
    logger.warn('job.late_result_discarded', { jobId: job.jobId });
    return { kind: 'discarded' };
  }
  // 加照片识别出的食物直接并入这一餐；并不进去（这一餐中途被改过等）时留给详情页的「待确认新增食物」。
  if (!opts.targetJobId && job.isAppend && opts.acceptAppendFoods) {
    await acceptPendingAppend(deps.db, job.mealId, deps.now(), job.jobId)
      .catch(() => logger.warn('append.auto_accept_failed', { jobId: job.jobId }));
  }
  return { kind: 'completed' };
}

async function runGateway(deps: AppDeps, opts: RunOptions, checkConfiguration: () => Promise<boolean>): Promise<RunSummary> {
  const gateway = deps.visionGateway!;
  const summary = emptySummary();
  const identity = gateway.identity();
  if (!identity) return { ...summary, stopReason: 'no_key' };
  if (!(await deps.isOnline())) return { ...summary, stopReason: 'offline' };

  const target = opts.targetJobId;
  if (!target) {
    let after: { createdAt: number; jobId: string } | undefined;
    while (!opts.signal?.aborted && gateway.identity() === identity) {
      const pending = await gatewayPendingJobs(deps.db, undefined, after);
      if (!pending.length) break;
      for (const existing of pending) {
        if (opts.signal?.aborted || gateway.identity() !== identity) break;
        const job = { ...existing, isAppend: !!existing.isAppend };
        const outcome = await runControlledGatewayJob(job, opts, scoped =>
          pollGateway(deps, job, scoped, identity, existing.startedAt, undefined, true));
        summary.processed += outcome.processed;
        summary.completed += outcome.completed;
        summary.failed += outcome.failed;
        summary.discarded += outcome.discarded;
        after = { createdAt: existing.createdAt, jobId: existing.jobId };
      }
      if (pending.length < 10) break;
    }
    return summary;
  }
  const pending = await gatewayPendingJobs(deps.db, target);
  const existing = pending[0];
  if (existing) {
    const job = { ...existing, isAppend: !!existing.isAppend };
    return runControlledGatewayJob(job, opts, scoped => pollGateway(deps, job, scoped, identity, existing.startedAt));
  }
  if (opts.signal?.aborted) return summary;
  const state = await getJobState(deps.db, target);
  if (!state || state === 'completed' || state === 'processing' || await hasGatewayOperation(deps.db, target)) return summary;
  await authorizeJobs(deps.db, [target], identity, deps.now(), 'manual', 1);
  const job = await claimNextJob(deps.db, deps.now(), identity, true,
    async () => gateway.identity() === identity && !opts.signal?.aborted && await checkConfiguration(), PROMPT_VERSION, target);
  if (!job) return summary;
  return runControlledGatewayJob(job, opts, async scoped => {
    let current: VisionStatus | undefined;
    let startedAt = deps.now();
    notifyRecordsChanged(scoped, job.mealId, 'started');
    try {
      if (!await deps.files.exists(job.relativePath)) {
        await markPhotoMissing(deps.db, job.photoId);
        throw new Error('missing image');
      }
      const image = await deps.prepareImage(deps.files.toUri(job.relativePath));
      if (image.base64.length > UPLOAD_MAX_BASE64_CHARS) {
        await fail(deps, job, 'payload_too_large', '图片超过上传限制', {}, true);
        notifyRecordsChanged(scoped, job.mealId);
        return { ...summary, processed: 1, failed: 1 };
      }
      startedAt = deps.now();
      if (!(await reserveRequest(deps.db, job.jobId, identity, startedAt, true,
        async () => gateway.identity() === identity && !scoped.signal?.aborted && await checkConfiguration(), true, true))) {
        await fail(deps, job, 'cancelled', '任务已停止或已有提交记录', {}, true);
        notifyRecordsChanged(scoped, job.mealId);
        return summary;
      }
      try {
        let sending: Promise<VisionStatus> | undefined;
        const started = await startReservedMealRequest(deps.db, job.jobId, deps.now, () => {
          if (scoped.signal?.aborted || gateway.identity() !== identity || isMaintenanceActive()) return false;
          sending = gateway.submit(job.jobId, image.base64, image.sha256, job.userDescription,
            job.isAppend ? 'append' : job.userDescription ? 'correction' : 'initial');
          void sending.catch(() => undefined);
          return true;
        });
        if (started !== 'started' || !sending) {
          await requeueUnsentJob(deps.db, job.jobId, deps.now());
          notifyRecordsChanged(scoped, job.mealId);
          return { ...summary, stopReason: 'cancelled' };
        }
        const submitted = sending;
        current = await readPollBeforeDeadline(() => submitted, Date.now() + 60_000, scoped.signal);
      } catch (error) {
        const rejection = classifyGatewayRejection(error);
        if (rejection && error instanceof AccountError) {
          await failGatewayRejection(deps, job, rejection, error.status);
          notifyRecordsChanged(scoped, job.mealId);
          return { ...summary, processed: 1, failed: 1 };
        }
        // Lost/aborted transport is ambiguous: keep the reservation and look up by ID.
      }
    } catch {
      const recorded = (await gatewayPendingJobs(deps.db, job.jobId)).length > 0;
      if (!recorded) await fail(deps, job, 'photo_unreadable', '无法准备识别照片', {}, true);
      notifyRecordsChanged(scoped, job.mealId);
      return { ...summary, stopReason: 'local_error' };
    }
    return pollGateway(deps, job, scoped, identity, startedAt, current);
  });
}

async function runControlledGatewayJob(job: ResultJob, opts: RunOptions, work: (scoped: RunOptions) => Promise<RunSummary>) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (opts.signal?.aborted) abort();
  else opts.signal?.addEventListener('abort', abort, { once: true });
  jobControllers.set(job.jobId, { mealId: job.mealId, controller });
  try { return await work({ ...opts, signal: controller.signal }); }
  finally {
    opts.signal?.removeEventListener('abort', abort);
    jobControllers.delete(job.jobId);
  }
}

async function pollGateway(deps: AppDeps, job: ResultJob, opts: RunOptions, identity: string,
  startedAt: number, current?: VisionStatus, recovery = false): Promise<RunSummary> {
  const gateway = deps.visionGateway!;
  const summary = emptySummary();
  const state = await getJobState(deps.db, job.jobId);
  if (state === 'queued' || state === 'failed_final') await resumeGatewayOperation(deps.db, job.jobId, deps.now());
  const deadline = Date.now() + Math.min(opts.timeoutMs ?? 60_000, recovery ? 1500 : 60_000);
  const initialDelay = 750;
  const nextDelay = createPollBackoff([initialDelay, 1_000, 1_500, 2_000, 3_000]);
  const lookup = () => gateway.lookup(job.jobId);
  let lookedUp = false;
  let finalLookup = false;
  let lookupSignIn = false;
  while (!opts.signal?.aborted && gateway.identity() === identity && Date.now() < deadline) {
    try {
      if (!current) {
        if (!await waitForPollingForeground(deadline, deps.pollingActivity, opts.signal)
          || opts.signal?.aborted || gateway.identity() !== identity) break;
        current = await readPollBeforeDeadline<VisionStatus>(lookup, deadline, opts.signal);
        lookedUp = true;
      }
    } catch (error) {
      if (opts.signal?.aborted || gateway.identity() !== identity) break;
      if (error instanceof AccountError && (error.status === 410 ||
        (error.status === 404 && deps.now() - startedAt > 60_000))) {
        await markDeliveryUncertain(deps.db, job.jobId, deps.now(), 'timeout');
        notifyRecordsChanged(opts, job.mealId);
        return { ...summary, processed: 1, failed: 1 };
      }
      // A fresh 404 can race a POST whose response was lost. All retries here are reads.
      if (!(error instanceof AccountError) || error.status !== 404) { lookupSignIn = classifyGatewayRejection(error) === 'sign_in'; break; }
    }
    if (opts.signal?.aborted || gateway.identity() !== identity) break;
    if (current?.state === 'succeeded' && current.result) {
      const outcome = await acceptRecognition(deps, job, opts, current.result);
      notifyRecordsChanged(opts, job.mealId);
      return { ...summary, processed: 1, completed: Number(outcome.kind === 'completed'), failed: Number(outcome.kind === 'failed'), discarded: Number(outcome.kind === 'discarded') };
    }
    if (current?.state === 'failed' || current?.state === 'cancelled' || current?.state === 'delivery_uncertain') {
      if (current.state === 'delivery_uncertain') await markDeliveryUncertain(deps.db, job.jobId, deps.now());
      else await fail(deps, job, 'bad_request', current.state === 'cancelled' ? '服务器已取消识别' : '服务器识别失败', {}, true);
      notifyRecordsChanged(opts, job.mealId);
      return { ...summary, processed: 1, failed: 1 };
    }
    if (recovery) return summary;
    // A fresh 404 keeps its existing retry cadence and does not advance the status backoff.
    const remaining = deadline - Date.now();
    if (finalLookup) { await waitForPoll(remaining, opts.signal); break; }
    const delay: number = current ? nextDelay(current.state) : initialDelay;
    // Keep a normal poll already due in the closing window. If backoff would miss
    // the window entirely, move one final lookup forward and bound its response wait.
    finalLookup = !!current && remaining - delay <= initialDelay && (delay < remaining || lookedUp);
    const wait = finalLookup && delay >= remaining ? Math.max(0, remaining - initialDelay) : Math.min(delay, remaining);
    await waitForPoll(wait, opts.signal);
    current = undefined;
  }
  if (gateway.identity() === identity) {
    await noteGatewayPending(deps.db, job.jobId, lookupSignIn ? '登录已失效，重新登录后继续查询结果，不会重复提交' : '等待服务器结果，恢复联网后继续查询');
    notifyRecordsChanged(opts, job.mealId);
  }
  return { ...summary, stopReason: opts.signal?.aborted ? 'cancelled' : 'network_error' };
}
