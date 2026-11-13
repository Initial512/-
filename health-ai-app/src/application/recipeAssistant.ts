/**
 * 用例：食谱 AI 推荐。
 *
 * - 用户每点一次「发送」就是对这一次请求的授权；发送前先把授权写进 recipe_ai_requests。
 * - 一次授权最多发一次请求，任何失败都不自动重试，是否再发由用户决定。
 * - 没有 Key、Key 未验证或已暂停、离线、正在清除数据时不发送，也不记授权。
 * - Key 无效或余额不足时沿用识别队列的做法：暂停 Key。
 * - 只发送用户输入和食谱库文字（见 recipeRequest.ts）；日志和数据库都不保存输入与返回内容。
 */
import type { ErrorClass } from '../domain/jobs/jobPolicy.ts';
import { MAX_HISTORY_EXCHANGES, MAX_QUESTION_CHARS, parseRecommendation, type RecipeAnswer, type RecipeExchange } from '../domain/recipes/recommendation.ts';
import { callDeepSeekChat } from '../infrastructure/deepseek/client.ts';
import { RECIPE_PROMPT_VERSION, buildRecipeRequestBody } from '../infrastructure/deepseek/recipeRequest.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { isMaintenanceActive, withLocalActivity } from '../infrastructure/maintenanceLock.ts';
import { getKeyPauseReason, setKeyPauseReason } from '../infrastructure/persistence/mealRepository.ts';
import { finishRecipeRequest, recordRecipeAuthorization } from '../infrastructure/persistence/recipeAiRepository.ts';
import type { AppDeps } from './deps.ts';
import { isQueueRunActive } from './jobRunner.ts';
import { withKeyGate } from './keyGate.ts';
import { isDefinitiveRejection } from './keySetup.ts';

/** v2：面板内不再常驻发送说明，发送内容与费用只在隐私页说明。 */
export const RECIPE_NOTICE_VERSION = 'recipe-send-v2';
/** 请求期间一直占着 Key 闸门（识别队列也在排这道闸），不用和识别一样等那么久。 */
export const RECIPE_TIMEOUT_MS = 30_000;

export type RecipeAskResult =
  | { kind: 'ok'; answer: RecipeAnswer }
  | { kind: 'no_key' | 'key_paused' | 'offline' | 'busy' | 'recognition_busy' | 'unavailable' }
  /** delivery：not_sent 确定没发出；uncertain 可能已送达；sent 服务端已响应。 */
  | { kind: 'failed'; errorClass: ErrorClass; delivery: 'not_sent' | 'uncertain' | 'sent'; keyPaused: boolean };

let inFlight = false;

export async function askRecipeAssistant(deps: AppDeps, history: readonly RecipeExchange[], input: string, signal?: AbortSignal): Promise<RecipeAskResult> {
  const question = input.trim().slice(0, MAX_QUESTION_CHARS);
  if (!question || signal?.aborted) return { kind: 'unavailable' };
  if (isQueueRunActive()) return { kind: 'recognition_busy' };
  if (inFlight) return { kind: 'busy' };
  inFlight = true;
  let authorized = false;
  // 授权落库后出错时用来补记结果；只在闭包里赋值。
  let requestId: string | null = null;
  try {
    if (isMaintenanceActive()) return { kind: 'unavailable' };
    const apiKey = await deps.keys.load();
    if (!apiKey) return { kind: 'no_key' };
    if (await getKeyPauseReason(deps.db)) return { kind: 'key_paused' };
    const instance = await deps.keys.verifiedInstance();
    if (!instance) return { kind: 'key_paused' };
    if (!(await deps.isOnline())) return { kind: 'offline' };
    const recent = history.slice(-MAX_HISTORY_EXCHANGES);
    const questions = [...history.map(exchange => exchange.question), question];
    const body = buildRecipeRequestBody(recent, question);

    return await withLocalActivity(() => withKeyGate<RecipeAskResult>(async () => {
      // 排队等 Key 闸门期间条件可能已变：发送前再确认一次。
      if (signal?.aborted || isMaintenanceActive() || await deps.keys.verifiedInstance() !== instance
        || await deps.keys.load() !== apiKey || await getKeyPauseReason(deps.db) || !(await deps.isOnline())) return { kind: 'unavailable' };
      const id = deps.newId();
      await recordRecipeAuthorization(deps.db, {
        id, now: deps.now(), noticeVersion: RECIPE_NOTICE_VERSION, promptVersion: RECIPE_PROMPT_VERSION,
        keyInstanceId: instance, turn: history.length + 1, inputChars: question.length,
      });
      authorized = true;
      requestId = id;
      logger.info('recipe.request', { requestId: id, turn: history.length + 1 });
      const res = await callDeepSeekChat({ apiKey, body, fetchImpl: deps.fetchImpl, timeoutMs: RECIPE_TIMEOUT_MS, signal, now: deps.now });

      if (!res.ok) {
        logger.warn('recipe.request_failed', { requestId: id, errorClass: res.errorClass, httpStatus: res.httpStatus });
        if (res.transportBlocked) {
          await finishRecipeRequest(deps.db, id, deps.now(), 'not_sent', { errorClass: res.errorClass });
          return { kind: 'failed', errorClass: res.errorClass, delivery: 'not_sent', keyPaused: false };
        }
        if (res.httpStatus === null) {
          await finishRecipeRequest(deps.db, id, deps.now(), 'delivery_uncertain', { errorClass: res.errorClass });
          return { kind: 'failed', errorClass: res.errorClass, delivery: 'uncertain', keyPaused: false };
        }
        await finishRecipeRequest(deps.db, id, deps.now(), 'failed', { errorClass: res.errorClass, httpStatus: res.httpStatus });
        const keyPaused = isDefinitiveRejection(res.errorClass);
        if (keyPaused) await setKeyPauseReason(deps.db, res.errorClass);
        return { kind: 'failed', errorClass: res.errorClass, delivery: 'sent', keyPaused };
      }

      const totalTokens = res.usage?.totalTokens ?? null;
      // 被截断的内容不采用。
      const answer = res.finishReason === 'length' ? null : parseRecommendation(res.content, questions);
      // outcome 记请求本身（服务端已正常响应、已计费）；内容没通过本地校验时 error_class 记 response_parse，两列各管一件事。
      await finishRecipeRequest(deps.db, id, deps.now(), 'succeeded', { errorClass: answer ? null : 'response_parse', httpStatus: res.httpStatus, totalTokens });
      logger.info('recipe.response', { requestId: id, httpStatus: res.httpStatus, totalTokens, picks: answer?.picks.length ?? null });
      return answer ? { kind: 'ok', answer } : { kind: 'failed', errorClass: 'response_parse', delivery: 'sent', keyPaused: false };
    }));
  } catch {
    // withLocalActivity 在清除数据期间拒绝；数据库写入失败也走这里。两种情况都不重试。
    logger.warn('recipe.request_aborted_locally', { authorized });
    // 授权已落库：补记一次，免得这一行停在 authorized、事后分不清「没发出」还是「结果没写进去」。
    // 只更新仍是 authorized 的行；补记本身失败也不再处理。
    if (requestId) await finishRecipeRequest(deps.db, requestId, deps.now(), 'delivery_uncertain', { errorClass: 'unknown' }).catch(() => undefined);
    // 授权已落库之后出错，无法确定请求有没有发出。
    return authorized ? { kind: 'failed', errorClass: 'unknown', delivery: 'uncertain', keyPaused: false } : { kind: 'unavailable' };
  } finally {
    inFlight = false;
  }
}
