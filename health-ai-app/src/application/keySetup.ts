/**
 * W1-11：保存 / 替换 / 重新测试 DeepSeek Key 的费用安全流程（P0）。
 *
 * - 先 prepareKeySetup：只做本地格式校验，并查真实的待识别数量；不发任何请求。
 * - 用户在确认框里明确同意后，界面才调用 confirmKeySetup / retestSavedKey（参数必须带 { agreed: true }）。
 * - 用户取消：界面不调用确认函数，因此不发请求、不保存 Key、照片继续排队。
 * - 测试成功：保存 Key、记下「已验证」、清除暂停，由界面启动队列。
 * - Key 无效或余额不足：不保存；替换时原 Key 不动。
 * - 网络等临时失败：第一次保存时保存为「未验证」并暂停识别（'unverified'）；替换时原 Key 不动、新 Key 不保存。
 * - 同一时刻只允许一次测试，防止连点造成重复请求。
 * - Key 只出现在安全存储和调用期内存；日志只写结果类别。
 */
import type { ErrorClass } from '../domain/jobs/jobPolicy.ts';
import { callDeepSeekChat } from '../infrastructure/deepseek/client.ts';
import { KEY_TEST_IMAGE_BASE64 } from '../infrastructure/deepseek/keyTestImage.ts';
import { buildKeyVerificationRequestBody } from '../infrastructure/deepseek/visionRequest.ts';
import { logger, registerCandidateSecretForRedaction } from '../infrastructure/logging/logger.ts';
import { countPendingRecognition, countResumableAuthorizedJobs, getKeyPauseReason, setKeyPauseReason, type KeyPauseReason, type ResumableAuthorizedJobs } from '../infrastructure/persistence/mealRepository.ts';
import { validateApiKeyFormat } from '../infrastructure/secrets/apiKeyStore.ts';
import type { AppDeps } from './deps.ts';
import { withKeyGate } from './keyGate.ts';
import { keySetupGeneration } from './keySetupValidity.ts';

export const KEY_TEST_TIMEOUT_MS = 30_000;

/** 用户在确认框里点了「同意并测试」才能构造这个值 */
export interface CostConsent { agreed: true }

export type KeyTestResult = { ok: true } | { ok: false; errorClass: ErrorClass; reason?: string };

export type KeySetupOutcome =
  | { kind: 'verified'; masked: string | null; resumable: ResumableAuthorizedJobs | null }
  | { kind: 'invalid_format'; reason: string }
  | { kind: 'rejected'; errorClass: ErrorClass; keptExisting: boolean; reason?: string }
  | { kind: 'saved_unverified'; errorClass: ErrorClass; reason?: string }
  | { kind: 'kept_existing'; errorClass: ErrorClass; reason?: string }
  | { kind: 'superseded' }
  | { kind: 'busy' };

export interface KeySetupPreview { ok: true; pending: number; replacing: boolean }

let inFlight = false;

/** 只有 Key 无效、余额不足才确定 Key 不能用；其他失败都可能是临时的。 */
export function isDefinitiveRejection(c: ErrorClass): boolean {
  return c === 'auth' || c === 'insufficient_balance';
}

export function keyFailureText(c: ErrorClass): string {
  const map: Partial<Record<ErrorClass, string>> = {
    network: '网络不可用', timeout: '请求超时', auth: 'Key 无效', insufficient_balance: '余额不足',
    rate_limited: '服务繁忙', server: '服务暂时不可用', bad_request: '请求配置需要检查', transport_blocked: '本机运行环境阻止发送，请求未发出', invalid_params: '请求配置需要检查',
    response_parse: '返回结果无法解析', cancelled: '已取消',
  };
  return map[c] ?? '原因未知';
}

/** 第一步：本地校验 + 查真实排队数量。不发请求，不写任何东西。 */
export async function prepareKeySetup(deps: AppDeps, input: string): Promise<KeySetupPreview | { ok: false; reason: string }> {
  const v = validateApiKeyFormat(input);
  if (!v.ok) return { ok: false, reason: v.reason };
  const [pending, status] = await Promise.all([countPendingRecognition(deps.db), deps.keys.status()]);
  return { ok: true, pending, replacing: status.hasKey };
}

/** 重新测试已保存的 Key 前：查真实排队数量。 */
export async function prepareRetest(deps: AppDeps): Promise<{ pending: number; hasKey: boolean; resumable: ResumableAuthorizedJobs }> {
  const [pending, status, instance] = await Promise.all([countPendingRecognition(deps.db), deps.keys.status(), deps.keys.verifiedInstance()]);
  const resumable = instance ? await countResumableAuthorizedJobs(deps.db, instance) : { taskCount: 0, remainingRequests: 0 };
  return { pending, hasKey: status.hasKey, resumable };
}

/** 用内置测试图发一次真实视觉请求（会产生费用）。离线时不发请求。 */
async function testDeepSeekKey(deps: AppDeps, apiKey: string, signal?: AbortSignal, isCurrent: () => boolean = () => true): Promise<KeyTestResult> {
  if (signal?.aborted) return { ok: false, errorClass: 'cancelled' };
  if (!(await deps.isOnline())) return { ok: false, errorClass: 'network' };
  if (!isCurrent() || signal?.aborted) return { ok: false, errorClass: 'cancelled' };
  logger.info('key.test_request');
  const res = await callDeepSeekChat({
    apiKey, body: buildKeyVerificationRequestBody(KEY_TEST_IMAGE_BASE64),
    fetchImpl: deps.fetchImpl, timeoutMs: KEY_TEST_TIMEOUT_MS, signal, now: deps.now,
  });
  if (!res.ok) { logger.warn('key.test_failed', { errorClass: res.errorClass, httpStatus: res.httpStatus }); return { ok: false, errorClass: res.errorClass, ...(res.transportBlocked ? { reason: res.message } : {}) }; }
  // 空盘可能合理地得到自然语言或空食物列表；认证测试不能依赖餐食结果的业务 schema。
  // 这里只证明服务成功返回非空内容，不代表食物识别可靠或营养可用。
  if (!res.content.trim()) { logger.warn('key.test_failed', { errorClass: 'response_parse' }); return { ok: false, errorClass: 'response_parse' }; }
  logger.info('key.test_ok', { totalTokens: res.usage?.totalTokens ?? null });
  return { ok: true };
}

async function exclusive(run: () => Promise<KeySetupOutcome>): Promise<KeySetupOutcome> {
  if (inFlight) return { kind: 'busy' };
  inFlight = true;
  try { return await run(); } finally { inFlight = false; }
}

/** 第二步（用户已同意）：测试新 Key，按结果决定保存、拒绝或保留原 Key。 */
export function confirmKeySetup(deps: AppDeps, input: string, consent: CostConsent, signal?: AbortSignal): Promise<KeySetupOutcome> {
  return exclusive(async () => {
    if (consent?.agreed !== true) throw new Error('缺少费用确认');
    const v = validateApiKeyFormat(input);
    if (!v.ok) return { kind: 'invalid_format', reason: v.reason };
    const generation = keySetupGeneration();
    const isCurrent = () => generation === keySetupGeneration() && !signal?.aborted;
    const existing = await deps.keys.status();
    registerCandidateSecretForRedaction(v.value);
    try {
      if (generation !== keySetupGeneration()) return { kind: 'superseded' };
      const r = await testDeepSeekKey(deps, v.value, signal, isCurrent);
      if (generation !== keySetupGeneration()) return { kind: 'superseded' };
      if (r.ok) {
        return withKeyGate(async () => {
        if (!isCurrent()) return { kind: 'superseded' };
        const previousKey = existing.hasKey ? await deps.keys.load() : null;
        const previousVerifiedAt = previousKey ? await deps.keys.verifiedAt() : null;
        const previousPause = previousKey ? await getKeyPauseReason(deps.db) : null;
        // 必须先持久暂停再写 SecureStore：即使中途崩溃或前后台恢复，也不能提前跑新 Key。
        await setKeyPauseReason(deps.db, 'unverified');
        try {
          const saved = await deps.keys.save(v.value);
          if (!saved.ok) throw new Error('保存 Key 时格式校验失败');
          await deps.keys.markVerified(deps.now());
          await setKeyPauseReason(deps.db, null);
          logger.info('key.saved_verified', { replaced: existing.hasKey });
          return { kind: 'verified', masked: saved.value, resumable: null };
        } catch (error) {
          // 可恢复的写入失败尽力还原旧 Key 和状态；恢复不完整时保持暂停。
          if (previousKey) {
            try {
              const restored = await deps.keys.save(previousKey);
              if (!restored.ok) throw new Error('恢复 Key 失败');
              if (previousVerifiedAt) await deps.keys.markVerified(previousVerifiedAt);
              await setKeyPauseReason(deps.db, previousPause as KeyPauseReason | null);
            } catch { logger.error('key.restore_failed', {}); }
          }
          throw error;
        }
        });
      }
      if (r.errorClass === 'cancelled') return { kind: 'rejected', errorClass: 'cancelled', keptExisting: existing.hasKey };
      if (isDefinitiveRejection(r.errorClass)) return { kind: 'rejected', errorClass: r.errorClass, keptExisting: existing.hasKey, ...(r.reason ? { reason: r.reason } : {}) };
      if (existing.hasKey) return { kind: 'kept_existing', errorClass: r.errorClass, ...(r.reason ? { reason: r.reason } : {}) };
      return withKeyGate(async () => {
        if (!isCurrent()) return { kind: 'superseded' };
        await setKeyPauseReason(deps.db, 'unverified');
        await deps.keys.save(v.value);
        logger.warn('key.saved_unverified', { errorClass: r.errorClass });
        return { kind: 'saved_unverified', errorClass: r.errorClass, ...(r.reason ? { reason: r.reason } : {}) };
      });
    } finally {
      registerCandidateSecretForRedaction(null);
    }
  });
}

/** 重新测试已保存的 Key（未验证、被暂停或旧版本保存的 Key）。用户已同意。 */
export function retestSavedKey(deps: AppDeps, consent: CostConsent, signal?: AbortSignal): Promise<KeySetupOutcome> {
  return exclusive(async () => {
    if (consent?.agreed !== true) throw new Error('缺少费用确认');
    const generation = keySetupGeneration();
    const isCurrent = () => generation === keySetupGeneration() && !signal?.aborted;
    const key = await deps.keys.load();
    if (!key) return { kind: 'invalid_format', reason: '还没有保存 Key' };
    if (generation !== keySetupGeneration()) return { kind: 'superseded' };
    const r = await testDeepSeekKey(deps, key, signal, isCurrent);
    if (generation !== keySetupGeneration()) return { kind: 'superseded' };
    if (r.ok) {
      return withKeyGate(async () => {
      if (!isCurrent()) return { kind: 'superseded' };
      if (await deps.keys.load() !== key) return { kind: 'kept_existing', errorClass: 'cancelled' };
      await deps.keys.markVerified(deps.now());
      const instance = await deps.keys.verifiedInstance();
      const resumable = instance ? await countResumableAuthorizedJobs(deps.db, instance) : { taskCount: 0, remainingRequests: 0 };
      await setKeyPauseReason(deps.db, resumable.taskCount > 0 ? 'awaiting_resume_confirmation' : null);
      const status = await deps.keys.status();
      return { kind: 'verified', masked: status.masked, resumable: resumable.taskCount > 0 ? resumable : null };
      });
    }
    if (isDefinitiveRejection(r.errorClass)) {
      return withKeyGate(async () => {
        if (!isCurrent()) return { kind: 'superseded' };
        if (await deps.keys.load() !== key) return { kind: 'superseded' };
        await setKeyPauseReason(deps.db, r.errorClass); // 当前 Key 无效 / 余额不足时暂停识别
        return { kind: 'rejected', errorClass: r.errorClass, keptExisting: true, ...(r.reason ? { reason: r.reason } : {}) };
      });
    }
    return { kind: 'kept_existing', errorClass: r.errorClass, ...(r.reason ? { reason: r.reason } : {}) }; // 临时失败：暂停状态保持原样
  });
}

export type QueueResumeDecision = 'later' | 'continue';
export type QueueResumeResolution = { kind: 'deferred' } | { kind: 'unavailable' } | { kind: 'resumed'; resumable: ResumableAuthorizedJobs };

/** “稍后”保持持久暂停；只有单独确认后才解除队列暂停。 */
export async function resolveAuthorizedQueueResume(deps: AppDeps, decision: QueueResumeDecision): Promise<QueueResumeResolution> {
  if (decision === 'later') return { kind: 'deferred' };
  return withKeyGate(async () => {
    if (await getKeyPauseReason(deps.db) !== 'awaiting_resume_confirmation') return { kind: 'unavailable' };
    const instance = await deps.keys.verifiedInstance();
    if (!instance) return { kind: 'unavailable' };
    const resumable = await countResumableAuthorizedJobs(deps.db, instance);
    await setKeyPauseReason(deps.db, null);
    return { kind: 'resumed', resumable };
  });
}

export type KeyStatusKind = 'none' | 'verified' | 'unverified' | 'legacy' | 'paused' | 'awaiting_resume';

/** M2 状态小标签（S3 已验证 / S5 未验证）；只有真实测试成功才叫「已验证」。 */
export async function readKeyStatus(deps: AppDeps): Promise<{ kind: KeyStatusKind; masked: string | null; verifiedAt: number | null; pauseReason: string | null }> {
  if (deps.visionGateway) {
    const ready = !!deps.visionGateway.identity();
    return { kind: ready ? 'verified' : 'none', masked: null, verifiedAt: null, pauseReason: null };
  }
  const [status, verifiedAt, pauseReason] = await Promise.all([deps.keys.status(), deps.keys.verifiedAt(), getKeyPauseReason(deps.db)]);
  if (!status.hasKey) return { kind: 'none', masked: null, verifiedAt: null, pauseReason };
  const kind: KeyStatusKind = pauseReason === 'awaiting_resume_confirmation' ? 'awaiting_resume'
    : pauseReason === 'unverified' ? 'unverified' : pauseReason ? 'paused' : verifiedAt ? 'verified' : 'legacy';
  return { kind, masked: status.masked, verifiedAt, pauseReason };
}

export type { ResumableAuthorizedJobs } from '../infrastructure/persistence/mealRepository.ts';
