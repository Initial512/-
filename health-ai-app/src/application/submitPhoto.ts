import { finishRetake } from './retakeRecovery.ts';
import { withLocalActivity } from '../infrastructure/maintenanceLock.ts';
/**
 * 用例：保存一张餐食照片并创建识别任务。
 * 顺序：照片落盘（私有目录）→ 单事务写 Meal/MealPhoto/AIJob → 由调度器异步识别。
 * 幂等：同一 clientOpId（一次拍照/选图操作）只生成一条 Meal。
 */
import { PROMPT_VERSION } from '../infrastructure/deepseek/config.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { assertRetakeAvailable, createMealWithPhotoAndJob } from '../infrastructure/persistence/mealRepository.ts';
import { persistPhoto, removePhotoFiles } from '../infrastructure/photos/photoStore.ts';
import { assertMealTimeReached } from '../domain/time/mealDateEdit.ts';
import { computeStatisticsDate } from '../domain/time/statisticsDate.ts';
import { createDatabaseScope, type SqlDatabase } from '../infrastructure/persistence/sqlDatabase.ts';
import type { AppDeps } from './deps.ts';

export interface SubmitPhotoInput {
  clientOpId: string;
  retake?: { oldMealId: string; mealType: string | null };
  sourceUri: string;
  tempFileId?: string;
  captureSource: 'camera' | 'library';
  width: number | null;
  height: number | null;
  /** 可靠拍摄时间；缺失时以导入时间暂代（PRD §6.3） */
  capturedAtUtc?: number | null;
  captureTzOffsetMin?: number;
}

export interface SubmitPhotoResult {
  created: boolean;
  mealId: string;
  jobId?: string;
  photoId?: string;
  relativePath?: string;
}

const inFlight = new Map<string, Promise<SubmitPhotoResult>>();

export function submitPhoto(deps: AppDeps, input: SubmitPhotoInput): Promise<SubmitPhotoResult> {
  // 第一道防线：同一进程内并发连点直接复用同一 Promise
  const pending = inFlight.get(input.clientOpId);
  if (pending) return pending.then((r) => ({ ...r, created: false }));
  const p = withLocalActivity(() => doSubmit(deps, input), true).finally(() => inFlight.delete(input.clientOpId));
  inFlight.set(input.clientOpId, p);
  return p;
}

async function doSubmit(rawDeps: AppDeps, input: SubmitPhotoInput): Promise<SubmitPhotoResult> {
  const deps: AppDeps<SqlDatabase> = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
  const existing = await deps.db.getFirstAsync<{ id: string }>('SELECT id FROM meals WHERE client_op_id = ?', [
    input.clientOpId,
  ]);
  if (existing) {
    if (input.retake) await finishRetake(deps, input.clientOpId);
    logger.info('submit.duplicate_ignored', { mealId: existing.id });
    return { created: false, mealId: existing.id };
  }
  if (input.retake) await assertRetakeAvailable(deps.db, input.retake.oldMealId);

  const now = deps.now();
  const capturedAt = input.capturedAtUtc ?? now;
  const tz = input.captureTzOffsetMin ?? deps.tzOffsetMin();
  // 替换沿用原餐次归属，时区换算后的代表时间可能晚于当前时刻。
  if (!input.retake && input.captureSource === 'library' && input.capturedAtUtc != null) {
    assertMealTimeReached(capturedAt, now, tz, 'backfill');
  }

  const photoId = deps.newId();
  const persisted = await persistPhoto(deps.files, input.sourceUri, photoId);

  let res: SubmitPhotoResult;
  const jobId = deps.newId();
  try {
    // 第二道防线：数据库 UNIQUE(client_op_id)，覆盖进程重启后的重放
    res = await createMealWithPhotoAndJob(deps.db, {
      clientOpId: input.clientOpId,
      retake: input.retake,
      mealId: deps.newId(),
      photoId,
      jobId,
      relativePath: persisted.relativePath,
      sha256: persisted.sha256,
      byteSize: persisted.byteSize,
      width: input.width,
      height: input.height,
      captureSource: input.captureSource,
      capturedAtUtc: capturedAt,
      tzOffsetMin: tz,
      statisticsDate: computeStatisticsDate(capturedAt, tz),
      promptVersion: PROMPT_VERSION,
      now,
    });
  } catch (e) {
    // 数据库失败：删除刚落盘的文件，避免孤儿
    await removePhotoFiles(deps.files, persisted.relativePath).catch(() => undefined);
    logger.error('submit.db_failed', { message: e instanceof Error ? e.message : 'unknown' });
    throw e;
  }
  if (!res.created) {
    await removePhotoFiles(deps.files, persisted.relativePath).catch(() => undefined);
    logger.info('submit.duplicate_ignored', { mealId: res.mealId });
  } else {
    logger.info('submit.created', { mealId: res.mealId, bytes: persisted.byteSize });
  }
  if (input.retake) await finishRetake(deps, input.clientOpId);
  return res.created ? { ...res, jobId, photoId, relativePath: persisted.relativePath } : res;
}
