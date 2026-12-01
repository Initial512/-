/**
 * 用例：食谱 AI 推荐。
 *
 * - 用户每点一次「发送」就是对这一次请求的授权；发送前先把授权写进 recipe_ai_requests。
 * - 一次授权最多发一次请求，任何失败都不自动重试，是否再发由用户决定。
 * - 登录失效、离线或正在清除数据时不发送。
 * - 只发送用户输入和食谱库文字（由后端选择食谱目录）；日志和数据库都不保存输入与返回内容。
 */
import type { ErrorClass } from '../domain/jobs/jobPolicy.ts';
import { MAX_HISTORY_EXCHANGES, MAX_QUESTION_CHARS, parseRecommendation, type RecipeAnswer, type RecipeExchange } from '../domain/recipes/recommendation.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { isMaintenanceActive, withLocalActivity } from '../infrastructure/maintenanceLock.ts';
import { finishRecipeRequest, recordRecipeAuthorization } from '../infrastructure/persistence/recipeAiRepository.ts';
import { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';
import type { AppDeps } from './deps.ts';
import { isQueueRunActive } from './jobRunner.ts';
import { AccountError } from './accounts/api.ts';
import { classifyGatewayRejection, type VisionStatus } from './accounts/visionGateway.ts';
import { createPollBackoff, readPollBeforeDeadline, waitForPoll, waitForPollingForeground } from './gatewayPolling.ts';

/** v2：面板内不再常驻发送说明，发送内容与费用只在隐私页说明。 */
const RECIPE_PROMPT_VERSION = 'recipe-recommend-v3';
export const RECIPE_NOTICE_VERSION = 'recipe-send-v2';
/** 托管食谱查询等待期限。 */
export const RECIPE_TIMEOUT_MS = 30_000;
const RECIPE_POLL_DELAYS = [500, 1_000, 1_500, 2_000, 3_000] as const;

export type RecipeAskResult =
  | { kind: 'ok'; answer: RecipeAnswer }
  | { kind: 'offline' | 'busy' | 'recognition_busy' | 'unavailable' | 'sign_in' | 'service_unavailable' }
  /** quota 和 rate_limited 均未建任务；server_pending 可能已排队，可按原操作继续查询。 */
  | { kind: 'quota' | 'rate_limited' }
  | { kind: 'server_pending'; resume?: undefined }
  | { kind: 'server_pending'; operationId: string; resume: (signal: AbortSignal) => Promise<RecipeAskResult> }
  /** delivery：not_sent 确定没发出；uncertain 可能已送达；sent 服务端已响应。 */
  | { kind: 'failed'; errorClass: ErrorClass; delivery: 'not_sent' | 'uncertain' | 'sent' };

let inFlight = false;

function isTransientLookupError(error: unknown): boolean {
  return error instanceof AccountError && [0, 404, 429, 500, 502, 503, 504].includes(error.status);
}

async function askGateway(deps: AppDeps, history: readonly RecipeExchange[], question: string, signal?: AbortSignal): Promise<RecipeAskResult> {
  const db = createDatabaseScope(deps.db);
  const gateway = deps.visionGateway;
  const library = deps.recipeCatalog;
  if (!gateway?.recommend || !library) return { kind: 'sign_in' };
  if (!(await deps.isOnline())) return { kind: 'offline' };
  const identity = gateway.identity();
  if (!identity) return { kind: 'sign_in' };
  const sameAccount = () => gateway.identity() === identity;
  const { value: { catalog_version: version } } = await library.list().catch(() => ({ value: { catalog_version: '' } }));
  if (!version || signal?.aborted || gateway.identity() !== identity) return { kind: 'service_unavailable' };
  return withLocalActivity(async () => {
    if (signal?.aborted || gateway.identity() !== identity) return { kind: 'sign_in' };
    const id = deps.newId();
    await recordRecipeAuthorization(db, {
      id, now: deps.now(), noticeVersion: RECIPE_NOTICE_VERSION, promptVersion: RECIPE_PROMPT_VERSION,
      keyInstanceId: identity, turn: history.length + 1, inputChars: question.length,
    });
    if (signal?.aborted) {
      await finishRecipeRequest(db, id, deps.now(), 'not_sent', { errorClass: 'unknown' });
      return { kind: 'server_pending' };
    }
    const accept = async (result: NonNullable<VisionStatus['result']>, signal?: AbortSignal,
      previous: 'authorized' | 'delivery_uncertain' | 'recovery' = 'authorized'): Promise<RecipeAskResult> => {
      const content = result.content;
      let raw: { recommendations?: unknown[] } | null = null;
      try { raw = JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { /* parsed again by the shared validator */ }
      const ids = Array.isArray(raw?.recommendations) ? raw.recommendations.slice(0, 12).flatMap(item => {
        const id = (item as { id?: unknown } | null)?.id;
        return typeof id === 'string' ? [id] : [];
      }) : [];
      await Promise.allSettled([...new Set(ids)].map(id => library.detail(id)));
      if (!sameAccount()) return { kind: 'server_pending' };
      if (signal?.aborted) {
        await finishRecipeRequest(db, id, deps.now(), 'succeeded', {}, previous);
        return { kind: 'service_unavailable' };
      }
      const answer = parseRecommendation(content, [question], library.peek);
      await finishRecipeRequest(db, id, deps.now(), 'succeeded', {
        errorClass: answer ? null : 'response_parse', totalTokens: result.usage?.totalTokens ?? null,
      }, previous);
      if (!sameAccount()) return { kind: 'server_pending' };
      return answer ? { kind: 'ok', answer } : { kind: 'failed', errorClass: 'response_parse', delivery: 'sent' };
    };
    let pendingLookup: Promise<VisionStatus> | undefined;
    let lookupInterrupted = false;
    let recoveryStarted = false;
    let retryNotBefore = 0;
    const lookupDelay = (status: string, nextDelay: ReturnType<typeof createPollBackoff>) =>
      Math.max(nextDelay(status), retryNotBefore - Date.now());
    const rememberLookupError = (error: unknown) => {
      if (error instanceof AccountError && error.status === 429 && error.retryAfterMs !== undefined) {
        retryNotBefore = Math.max(retryNotBefore, Date.now() + error.retryAfterMs);
      }
    };
    const resume = async (signal: AbortSignal): Promise<RecipeAskResult> => {
      if (recoveryStarted || signal.aborted || !sameAccount()) return { kind: 'server_pending' };
      recoveryStarted = true;
      const stillPending = (): RecipeAskResult => !signal.aborted && sameAccount()
        ? { kind: 'server_pending', operationId: id, resume }
        : { kind: 'server_pending' };
      let terminalLookup = false;
      try {
        if (!await waitForPollingForeground(null, deps.pollingActivity, signal)) return stillPending();
        const current = () => !signal.aborted && sameAccount();
        const deadline = Date.now() + RECIPE_TIMEOUT_MS;
        const nextDelay = createPollBackoff(RECIPE_POLL_DELAYS);
        // 429 的最早可查询时间属于原 operationId；每轮恢复在首个 GET 前也要遵守，且不得突破本轮窗口。
        if ((lookupInterrupted || Date.now() < retryNotBefore) && current()) {
          await waitForPoll(Math.min(lookupDelay('network', nextDelay), deadline - Date.now()), signal);
        }
        while (current() && Date.now() < deadline) {
          if (!await waitForPollingForeground(deadline, deps.pollingActivity, signal) || !current()) break;
          let status = 'network';
          try {
            const observed = await withLocalActivity(async (): Promise<RecipeAskResult | VisionStatus> => {
              if (!current()) return { kind: 'server_pending' };
              const pending = pendingLookup;
              pendingLookup = undefined;
              const state = await readPollBeforeDeadline(() => pending ?? gateway.lookup(id, signal), deadline, signal);
              if (!current()) return { kind: 'server_pending' };
              if (!state) return stillPending();
              if (state.state === 'succeeded' && state.result) return accept(state.result, signal, 'recovery');
              if (state.state === 'failed' || state.state === 'cancelled') {
                await finishRecipeRequest(db, id, deps.now(), 'failed', { errorClass: 'unknown' }, 'recovery');
                return current() ? { kind: 'service_unavailable' } : { kind: 'server_pending' };
              }
              return state;
            });
            if ('kind' in observed) return observed;
            if (!['accepted', 'queued', 'dispatching'].includes(observed.state)) break;
            status = observed.state;
          } catch (error) {
            rememberLookupError(error);
            if (!isTransientLookupError(error)) {
              // Local result persistence may recover on the next read-only resume; terminal HTTP failures may not.
              if (!(error instanceof AccountError)) return stillPending();
              terminalLookup = true;
              break;
            }
          }
          await waitForPoll(Math.min(lookupDelay(status, nextDelay), deadline - Date.now()), signal);
        }
        return terminalLookup ? { kind: 'server_pending' } : stillPending();
      } finally {
        recoveryStarted = false;
      }
    };
    let mayBeQueued = false;
    let deadline = Infinity;
    const pendingResult = (recover = false): RecipeAskResult =>
      (recover || (mayBeQueued && (lookupInterrupted || Date.now() >= deadline))) && !signal?.aborted && sameAccount()
        ? { kind: 'server_pending', operationId: id, resume }
        : { kind: 'server_pending' };
    try {
      let state = await gateway.recommend!(id, question, history.slice(-MAX_HISTORY_EXCHANGES), version, signal).then(value => {
        mayBeQueued = true;
        return value;
      }).catch(error => {
        // A lost POST reply may already have queued work. Recover solely by polling its id.
        if (error instanceof AccountError && error.status === 0) {
          mayBeQueued = error.code !== 'cancelled';
          if (signal?.aborted || !mayBeQueued) throw error;
          return undefined;
        }
        throw error;
      });
      deadline = Date.now() + RECIPE_TIMEOUT_MS;
      const nextDelay = createPollBackoff(RECIPE_POLL_DELAYS);
      const lookup = async () => {
        if (!await waitForPollingForeground(deadline, deps.pollingActivity, signal) || !sameAccount()) return;
        // Recovery takes over a read already in flight when the first window closes.
        try {
          const state = await readPollBeforeDeadline(() => {
            pendingLookup = gateway.lookup(id, signal);
            return pendingLookup;
          }, deadline, signal);
          if (state) pendingLookup = undefined;
          return state;
        } catch (error) {
          pendingLookup = undefined;
          rememberLookupError(error);
          if (isTransientLookupError(error)) {
            lookupInterrupted = true;
            return;
          }
          throw error;
        }
      };
      if (!state) state = await lookup();
      while (state && ['accepted', 'queued', 'dispatching'].includes(state.state) && Date.now() < deadline
        && !signal?.aborted && sameAccount()) {
        await waitForPoll(Math.min(lookupDelay(state.state, nextDelay), deadline - Date.now()), signal);
        state = await lookup();
      }
      if (!sameAccount()) return { kind: 'server_pending' };
      if (state?.state !== 'succeeded' || !state.result) {
        const failed = state?.state === 'failed' || state?.state === 'cancelled';
        await finishRecipeRequest(db, id, deps.now(), failed ? 'failed' : 'delivery_uncertain', { errorClass: 'unknown' });
        return failed ? { kind: 'service_unavailable' } : pendingResult(state?.state === 'delivery_uncertain');
      }
      return await accept(state.result, signal);
    } catch (error) {
      if (!sameAccount()) return { kind: 'server_pending' };
      const rejection = mayBeQueued ? null : classifyGatewayRejection(error);
      const notSent = !mayBeQueued && signal?.aborted && error instanceof AccountError && error.code === 'cancelled';
      await finishRecipeRequest(db, id, deps.now(), rejection || notSent ? 'not_sent' : 'delivery_uncertain', { errorClass: 'unknown' }).catch(() => undefined);
      if (!rejection) return pendingResult((mayBeQueued && !(error instanceof AccountError)) || (!mayBeQueued && !notSent));
      return { kind: rejection === 'sign_in' || rejection === 'quota' || rejection === 'rate_limited' ? rejection : 'service_unavailable' };
    }
  });
}

export async function askRecipeAssistant(deps: AppDeps, history: readonly RecipeExchange[], input: string, signal?: AbortSignal): Promise<RecipeAskResult> {
  const question = input.trim().slice(0, MAX_QUESTION_CHARS);
  if (!question || signal?.aborted) return { kind: 'unavailable' };
  if (isQueueRunActive()) return { kind: 'recognition_busy' };
  if (inFlight) return { kind: 'busy' };
  inFlight = true;
  // 授权落库后出错时用来补记结果；只在闭包里赋值。
  try {
    if (isMaintenanceActive()) return { kind: 'unavailable' };
    return await askGateway(deps, history, question, signal);
  } catch {
    logger.warn('recipe.request_aborted_locally', {});
    return { kind: 'unavailable' };
  } finally {
    inFlight = false;
  }
}
