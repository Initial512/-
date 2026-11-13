import { abortAllJobs } from './jobRunner.ts';
import type { AppDeps } from './deps.ts';
import { withMaintenance, setCleanupPending } from '../infrastructure/maintenanceLock.ts';
import { logger } from '../infrastructure/logging/logger.ts';

export const KEY_SETTING_KEYS = ['deepseek_key_paused_reason'] as const;
type Progress = { paths_json: string; completed: number };
/** 清单不是字符串数组时返回 null，调用方按「无可删文件」处理。 */
function parsePaths(json: string): string[] | null {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) && value.every(v => typeof v === 'string') ? value : null;
  } catch { return null; }
}
/**
 * 每删多少个文件写一次剩余清单。
 * 原来每删一张就重写整个数组，N 张照片的总写入约 N²/2 条路径（1000 张 ≈ 20MB 无意义写入）。
 * 崩溃重试是幂等的（`exists` 为 false 就跳过），所以按批写不会留下未清理的文件。
 */
const FILE_BATCH = 25;
/** This dedicated table survives app_settings cleanup. The delete and manifest commit together. */
async function finishFiles(deps: AppDeps, progress: Progress): Promise<void> {
  if (progress.completed) { setCleanupPending(false); return; }
  setCleanupPending(true);
  const remaining = parsePaths(progress.paths_json);
  if (!remaining) {
    // 清单损坏不能挡住启动：库已在事务里清空，剩下的文件由启动时的孤儿扫描回收。
    logger.error('data_clear.manifest_corrupt');
    await deps.db.runAsync('UPDATE data_clear_progress SET completed=1 WHERE id=1');
    setCleanupPending(false);
    return;
  }
  try {
    while (remaining.length) {
      const batch = remaining.splice(0, FILE_BATCH);
      for (const path of batch) {
        if (await deps.files.exists(path)) await deps.files.remove(path);
      }
      if (remaining.length) {
        await deps.db.runAsync('UPDATE data_clear_progress SET paths_json=? WHERE id=1', [JSON.stringify(remaining)]);
      }
    }
    await deps.db.runAsync('UPDATE data_clear_progress SET completed=1 WHERE id=1');
    setCleanupPending(false);
  } catch {
    throw new Error('数据已清除，照片清理待重试；请重启应用重试');
  }
}
export async function clearAllData(deps: AppDeps): Promise<void> {
  const clearing = withMaintenance(async () => {
    const prior = await deps.db.getFirstAsync<Progress>('SELECT * FROM data_clear_progress WHERE id=1');
    if (prior && !prior.completed) { await finishFiles(deps, prior); return; }
    const paths = await deps.files.listAllPhotos();
    await deps.db.transaction(async tx => {
      await tx.runAsync('INSERT OR REPLACE INTO data_clear_progress(id,paths_json,completed) VALUES(1,?,0)', [JSON.stringify(paths)]);
      for (const table of ['recipe_ai_requests', 'retake_operations', 'food_items', 'ai_jobs', 'meal_photos', 'meals', 'nutrition_plans', 'health_profiles']) await tx.runAsync(`DELETE FROM ${table}`);
      await tx.runAsync('DELETE FROM app_settings WHERE key NOT IN (?)', [...KEY_SETTING_KEYS]);
    });
    for (const sql of ['PRAGMA wal_checkpoint(TRUNCATE);', 'VACUUM;']) {
      try { await deps.db.execAsync(sql); } catch { logger.warn('data_clear.compaction_failed', { operation: sql }); }
    }
    await finishFiles(deps, { paths_json: JSON.stringify(paths), completed: 0 });
  });
  abortAllJobs();
  return clearing;
}
/** On restart only file cleanup is retried. Never replay the database deletion. */
export async function resumeDataClear(deps: AppDeps): Promise<boolean> {
  const progress = await deps.db.getFirstAsync<Progress>('SELECT * FROM data_clear_progress WHERE id=1');
  if (!progress) return false;
  await withMaintenance(() => finishFiles(deps, progress));
  const seen = await deps.db.getFirstAsync("SELECT key FROM app_settings WHERE key='health_onboarding_seen'");
  if (seen) { await deps.db.runAsync('DELETE FROM data_clear_progress WHERE id=1'); return false; }
  return true;
}
