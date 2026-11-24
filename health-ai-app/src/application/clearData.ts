import { abortAllJobs } from './jobRunner.ts';
import type { AppDeps } from './deps.ts';
import { withMaintenance, setCleanupPending } from '../infrastructure/maintenanceLock.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { clearPreparedImageCache } from '../infrastructure/photos/preparedImageCache.ts';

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
type ClearDeps = Pick<AppDeps, 'db' | 'files' | 'now'>;
async function finishFiles(deps: ClearDeps, progress: Progress): Promise<void> {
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
    // Boolean per-file existence checks may also mask an access failure. Completion
    // requires a fresh, complete directory scan, not merely an exhausted old manifest.
    const residual = await deps.files.listAllPhotos();
    if (residual.length) {
      await deps.db.runAsync('UPDATE data_clear_progress SET paths_json=? WHERE id=1', [JSON.stringify(residual)]);
      throw new Error('photo cleanup remains pending');
    }
    await deps.db.runAsync('UPDATE data_clear_progress SET completed=1 WHERE id=1');
    setCleanupPending(false);
  } catch {
    throw new Error('数据已清除，照片清理待重试；请重启应用重试');
  }
}
// Versioned, non-sensitive intent in the existing progress table. An array still means
// the database deletion and complete file manifest committed atomically.
const SCAN_PENDING = '{"phase":"scan_pending_v1"}';
const CLOUD_SCAN_PENDING = '{"phase":"scan_pending_v1","sync":"cloud_reset"}';
const GENERATION_SCAN_PENDING = '{"phase":"scan_pending_v1","sync":"generation_changed"}';
export type ClearSyncMode = 'local' | 'cloud_reset' | 'generation_changed';
async function scanAndClear(deps: ClearDeps, rollback?: { prior: Progress | null }, syncMode: ClearSyncMode = 'local'): Promise<void> {
  const pendingMarker = syncMode === 'cloud_reset' ? CLOUD_SCAN_PENDING : syncMode === 'generation_changed' ? GENERATION_SCAN_PENDING : SCAN_PENDING;
  let paths: string[];
  try { paths = await deps.files.listAllPhotos(); }
  catch (error) { setCleanupPending(true); throw error; }
  try {
    await deps.db.transaction(async tx => {
      await tx.runAsync('INSERT OR REPLACE INTO data_clear_progress(id,paths_json,completed) VALUES(1,?,0)', [JSON.stringify(paths)]);
      for (const table of ['recipe_ai_requests', 'retake_operations', 'food_items', 'ai_jobs', 'meal_photos', 'meals', 'nutrition_plans', 'health_profiles', 'weight_entries']) await tx.runAsync(`DELETE FROM ${table}`);
      await tx.runAsync('DELETE FROM app_settings WHERE key NOT IN (?)', [...KEY_SETTING_KEYS]);
      for (const table of ['sync_outbox', 'sync_entity_versions', 'sync_conflicts']) await tx.runAsync(`DELETE FROM ${table}`);
      await tx.runAsync(`UPDATE sync_state SET cursor=0,generation=CASE WHEN ?='cloud_reset' THEN generation ELSE 0 END,
        bootstrap_snapshot_id=NULL,bootstrap_offset=0,bootstrap_complete=0,bootstrap_manifest_json=NULL,
        disabled=?,reset_pending=?,reset_operation_id=CASE WHEN ?='cloud_reset' THEN reset_operation_id ELSE NULL END,
        last_status=?,last_error=NULL,retry_after=0,failures=0,updated_at=? WHERE id=1`,
      [syncMode, syncMode === 'local' ? 1 : 0, syncMode === 'cloud_reset' ? 2 : 0, syncMode,
        syncMode === 'cloud_reset' ? 'reset_pending' : 'idle', deps.now()]);
    });
  } catch (error) {
    // Preserve the established initial-transaction rollback contract. A resumed scan
    // keeps its already-pending intent; no database deletion was committed in either case.
    if (rollback) {
      try {
        // Do not overwrite a committed array manifest if only the commit acknowledgement failed.
        const restored = rollback.prior
          ? await deps.db.runAsync('UPDATE data_clear_progress SET paths_json=?,completed=? WHERE id=1 AND paths_json=? AND completed=0', [rollback.prior.paths_json, rollback.prior.completed, pendingMarker])
          : await deps.db.runAsync('DELETE FROM data_clear_progress WHERE id=1 AND paths_json=? AND completed=0', [pendingMarker]);
        setCleanupPending(restored.changes === 0);
      } catch { setCleanupPending(true); }
    } else setCleanupPending(true);
    throw error;
  }
  for (const sql of ['PRAGMA wal_checkpoint(TRUNCATE);', 'VACUUM;']) {
    try { await deps.db.execAsync(sql); } catch { logger.warn('data_clear.compaction_failed', { operation: sql }); }
  }
  await finishFiles(deps, { paths_json: JSON.stringify(paths), completed: 0 });
}
export async function clearAllData(deps: ClearDeps, options: { syncMode?: ClearSyncMode } = {}): Promise<void> {
  clearPreparedImageCache();
  const syncMode = options.syncMode ?? 'local';
  const pendingMarker = syncMode === 'cloud_reset' ? CLOUD_SCAN_PENDING : syncMode === 'generation_changed' ? GENERATION_SCAN_PENDING : SCAN_PENDING;
  const clearing = withMaintenance(async () => {
    setCleanupPending(true);
    const prior = await deps.db.getFirstAsync<Progress>('SELECT * FROM data_clear_progress WHERE id=1');
    if (prior && !prior.completed) {
      if (prior.paths_json === pendingMarker) await scanAndClear(deps, undefined, syncMode);
      else await finishFiles(deps, prior);
      return;
    }
    // Persist before enumeration: process death or access/IO failure cannot lose the
    // original clear request. Never delete database rows before a complete scan exists.
    // The pending fence spans the read/write acknowledgement window.
    try {
      await deps.db.runAsync('INSERT OR REPLACE INTO data_clear_progress(id,paths_json,completed) VALUES(1,?,0)', [pendingMarker]);
    } catch (error) {
      try {
        const durable = await deps.db.getFirstAsync<Progress>('SELECT * FROM data_clear_progress WHERE id=1');
        setCleanupPending(!!durable && !durable.completed);
      } catch { /* Unknown commit outcome: keep the fence until a successful recovery read. */ }
      throw error;
    }
    await scanAndClear(deps, { prior }, syncMode);
  });
  abortAllJobs();
  return clearing;
}
/** Scan-pending means DB deletion has NOT committed; array manifests retry files only. */
export async function resumeDataClear(deps: ClearDeps): Promise<boolean> {
  return withMaintenance(async () => {
    let progress: Progress | null;
    try { progress = await deps.db.getFirstAsync<Progress>('SELECT * FROM data_clear_progress WHERE id=1'); }
    catch (error) { setCleanupPending(true); throw error; }
    // A confirmed absent intent resolves an earlier uncertain, uncommitted write.
    if (!progress) { setCleanupPending(false); return false; }
    if (!progress.completed && [SCAN_PENDING, CLOUD_SCAN_PENDING, GENERATION_SCAN_PENDING].includes(progress.paths_json)) {
      abortAllJobs();
      const syncMode: ClearSyncMode = progress.paths_json === CLOUD_SCAN_PENDING ? 'cloud_reset'
        : progress.paths_json === GENERATION_SCAN_PENDING ? 'generation_changed' : 'local';
      await scanAndClear(deps, undefined, syncMode);
    } else await finishFiles(deps, progress);
    const seen = await deps.db.getFirstAsync("SELECT key FROM app_settings WHERE key='health_onboarding_seen'");
    if (seen) { await deps.db.runAsync('DELETE FROM data_clear_progress WHERE id=1'); return false; }
    return true;
  });
}
