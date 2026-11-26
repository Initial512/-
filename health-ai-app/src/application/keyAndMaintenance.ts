import { recoverRetakes } from './retakeRecovery.ts';
import { withLocalActivity, withPhotoScan } from '../infrastructure/maintenanceLock.ts';
/**
 * 用例：Key 保存/删除（同时管理暂停标记）、删除餐食、启动时一致性修复、Key 泄露自检。
 */
import { logger, getLogEntries } from '../infrastructure/logging/logger.ts';
import {
  cancelMeal,
  getKeyPauseReason,
  listReferencedPhotoPaths,
  recoverInterruptedJobs,
  setKeyPauseReason,
} from '../infrastructure/persistence/mealRepository.ts';
import { findOrphanPhotos, removePhotoFile, removePhotoFilesWithResult, type PhotoRemovalResult } from '../infrastructure/photos/photoStore.ts';
import { thumbRelativePath } from '../domain/photos/photoPaths.ts';
import { clearDeletedMealDescriptions, clearDeletedMealTaskText, purgeDeletedMealRemnants } from '../infrastructure/persistence/retention.ts';
import type { AppDeps } from './deps.ts';
import { abortMealJobs, isQueueRunActive } from './jobRunner.ts';
import { withKeyGate } from './keyGate.ts';
import { invalidateKeySetups } from './keySetupValidity.ts';

export async function deleteApiKey(deps: AppDeps): Promise<void> {
  await withKeyGate(async () => {
    invalidateKeySetups();
    try {
      await setKeyPauseReason(deps.db, 'unverified');
      await deps.keys.remove();
      // W1-11：「未验证」只属于刚删掉的这个 Key；Key 无效 / 余额不足的暂停照旧保留（原语义）
      if ((await getKeyPauseReason(deps.db)) === 'unverified') await setKeyPauseReason(deps.db, null);
      logger.info('key.deleted');
    } finally {
      // Verification may start while SecureStore is awaited. Fence that work too, even on failure.
      invalidateKeySetups();
    }
  });
}

/**
 * 单条删除：软删除 + 删照片文件。
 * 文件删除并行发起——一张餐食可能有多张照片，串行等每一张会让批量删除的耗时随照片数线性叠加。
 * 单张失败只吞掉自己的错误，不影响其余文件，也不回退已经提交的软删除。
 */
export async function deleteMeal(deps: AppDeps, mealId: string, unapprovedOnly = false): Promise<PhotoRemovalResult[]> {
  return withLocalActivity(async () => {
  const paths = await cancelMeal(deps.db, mealId, deps.now(), unapprovedOnly);
  abortMealJobs(mealId);
  let referenced: Set<string>;
  try {
    referenced = new Set((await listReferencedPhotoPaths(deps.db)).flatMap(path => [path, thumbRelativePath(path)]));
  } catch {
    logger.warn('meal.photo_cleanup_reference_check_failed', { mealId });
    return paths.map(() => ({ main: 'failed', thumbnail: 'failed' }));
  }
  const results = await Promise.all(paths.map((p) => removePhotoFilesWithResult(deps.files, p, referenced)));
  const mainFailed = results.filter(result => result.main === 'failed').length;
  const thumbnailFailed = results.filter(result => result.thumbnail === 'failed').length;
  const referencedCount = results.reduce((count, result) => count + Number(result.main === 'referenced') + Number(result.thumbnail === 'referenced'), 0);
  if (mainFailed || thumbnailFailed) logger.warn('meal.photo_cleanup_failed', { mealId, mainFailed, thumbnailFailed });
  if (referencedCount) logger.warn('meal.photo_cleanup_referenced', { mealId, count: referencedCount });
  logger.info('meal.deleted', { mealId, photos: paths.length });
  return results;
  });
}

/**
 * 批量删除：逐条软删除（各自一个事务，某条失败不影响其余，界面据此保留失败项可重试），
 * 全部提交后**只扫一次**仍被引用的照片，再并发删文件。
 * 原来每条各扫一次全表引用，N 条就是 N 次全表扫描。文件清理失败不算删除失败（与 deleteMeal 一致）。
 */
export async function deleteMeals(deps: AppDeps, mealIds: readonly string[]): Promise<{ deleted: string[]; failed: string[] }> {
  return withLocalActivity(async () => {
  const removed: { mealId: string; paths: string[] }[] = [];
  const failed: string[] = [];
  for (const mealId of mealIds) {
    try { removed.push({ mealId, paths: await cancelMeal(deps.db, mealId, deps.now()) }); abortMealJobs(mealId); }
    catch { failed.push(mealId); }
  }
  const deleted = removed.map(r => r.mealId);
  if (!removed.length) return { deleted, failed };
  let referenced: Set<string>;
  try {
    referenced = new Set((await listReferencedPhotoPaths(deps.db)).flatMap(path => [path, thumbRelativePath(path)]));
  } catch {
    logger.warn('meal.photo_cleanup_reference_check_failed', { count: removed.length });
    return { deleted, failed };
  }
  const results = await Promise.all(removed.flatMap(r => r.paths.map(p => removePhotoFilesWithResult(deps.files, p, referenced))));
  const mainFailed = results.filter(result => result.main === 'failed').length;
  const thumbnailFailed = results.filter(result => result.thumbnail === 'failed').length;
  if (mainFailed || thumbnailFailed) logger.warn('meal.photo_cleanup_failed', { count: removed.length, mainFailed, thumbnailFailed });
  logger.info('meal.batch_deleted', { count: removed.length, photos: results.length });
  return { deleted, failed };
  });
}

/**
 * 冷启动回收用的租约。**0 是有意为之，不是漏传**：
 * 此时本进程还没有任何在途请求（`isQueueRunActive()` 为 false 才会走到这里），
 * 数据库里所有 processing 都来自上一个已死的进程，可以立即重排。
 * 若改成 PROCESSING_LEASE_MS，崩溃后的任务要白等 3 分钟才恢复。
 */
const COLD_START_LEASE_MS = 0;

/** 仅在本进程没有活动队列时恢复中断任务；界面重建可能与既有请求重叠。首屏之前必须做完，队列启动依赖它。 */
export async function recoverOnStartup(deps: AppDeps): Promise<number> {
  // 旧版本升级留下的镜像按 schema 版本只修一次；中断任务每次启动照常恢复。
  return isQueueRunActive() ? 0 : recoverInterruptedJobs(deps.db, deps.now(), COLD_START_LEASE_MS, true);
}

/**
 * 首屏之后再做的维护：先回收软删除残留的照片行，再扫孤儿文件，这样被回收的照片文件一次启动就能清掉。
 * 目录遍历随照片数线性增长，不挡首屏。维护失败绝不能影响使用。
 */
export async function deferredStartupMaintenance(deps: AppDeps): Promise<{ orphansRemoved: number; orphansFailed: number; purged: number }> {
  try {
    await withLocalActivity(() => recoverRetakes(deps), true);
  } catch {
    logger.warn('startup.retake_recovery_failed');
  }
  try {
    await withLocalActivity(() => clearDeletedMealDescriptions(deps.db));
  } catch (error) {
    logger.warn('startup.deleted_descriptions_failed', { message: error instanceof Error ? error.message : 'unknown' });
  }
  try {
    await withLocalActivity(() => clearDeletedMealTaskText(deps.db));
  } catch {
    logger.warn('startup.deleted_task_text_failed', {});
  }
  // 软删除残留的回收（7 天一次，内部自带节流）。
  let purged = 0;
  try {
    purged = (await withLocalActivity(() => purgeDeletedMealRemnants(deps.db, deps.now()))).purged;
  } catch (error) {
    logger.warn('startup.retention_failed', { message: error instanceof Error ? error.message : 'unknown' });
  }
  let orphansRemoved = 0;
  let orphansFailed = 0;
  try {
    await withPhotoScan(async () => {
      const orphans = await findOrphanPhotos(deps.files, await listReferencedPhotoPaths(deps.db));
      for (const orphan of orphans) {
        const result = await removePhotoFile(deps.files, orphan);
        if (result === 'deleted') orphansRemoved++;
        if (result === 'failed') orphansFailed++;
      }
    });
    if (orphansFailed) logger.warn('startup.orphan_cleanup_failed', { count: orphansFailed });
  } catch {
    logger.warn('startup.orphan_scan_failed', {});
  }
  return { orphansRemoved, orphansFailed, purged };
}

export interface LeakScanResult {
  scannedTables: number;
  scannedLogEntries: number;
  hits: string[];
}

/**
 * Key 泄露自检：在 SQLite 全部文本列与内存日志中查找当前 Key 原文。
 * 只返回命中的位置名，不返回内容。
 */
export async function scanForKeyLeak(deps: AppDeps): Promise<LeakScanResult | null> {
  const key = await deps.keys.load();
  if (!key) return null;
  const hits: string[] = [];
  const tables = await deps.db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  // 每张表只扫一遍：一条 SELECT 同时算出各文本列是否命中（原来是「表 × 列」次全表扫描）。
  // 不按声明类型跳过列：SQLite 是动态类型，INTEGER 列也能存下一段文本，跳过会缩小自检覆盖面。
  for (const t of tables) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t.name)) continue;
    const cols = (await deps.db.getAllAsync<{ name: string }>(`PRAGMA table_info(${t.name})`))
      .filter(c => /^[A-Za-z_][A-Za-z0-9_]*$/.test(c.name));
    if (!cols.length) continue;
    const r = await deps.db.getFirstAsync<Record<string, number | null>>(
      `SELECT ${cols.map((c, i) => `MAX(instr(CAST(${c.name} AS TEXT), ?1) > 0) AS c${i}`).join(', ')} FROM ${t.name}`,
      [key],
    );
    cols.forEach((c, i) => { if ((r?.[`c${i}`] ?? 0) > 0) hits.push(`sqlite:${t.name}.${c.name}`); });
  }
  const logs = getLogEntries();
  logs.forEach((e, i) => {
    if (e.event.includes(key) || (e.detail ?? '').includes(key)) hits.push(`log:#${i}`);
  });
  return { scannedTables: tables.length, scannedLogEntries: logs.length, hits };
}
