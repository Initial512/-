import { abortAllJobs } from './jobRunner.ts';
import type { AppDeps } from './deps.ts';
import { withMaintenance, setCleanupPending } from '../infrastructure/maintenanceLock.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { clearPreparedImageCache, retryUploadJpegCleanup } from '../infrastructure/photos/preparedImageCache.ts';

import { deleteBusinessData, GENERATION_CLEANUP_PENDING } from '../infrastructure/persistence/businessDataCleanup.ts';
import { createDatabaseScope, type SqlDatabase, type SqlDatabaseSource, type SqlExecutor } from '../infrastructure/persistence/sqlDatabase.ts';

type Progress = { paths_json: string; completed: number };
/** 清单不是字符串数组时返回 null。 */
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
type ClearDeps = Pick<AppDeps<SqlDatabase>, 'db' | 'files' | 'now'>;
type ClearInputDeps = Omit<ClearDeps, 'db'> & { db: SqlDatabaseSource };
async function listClearFiles(files: ClearDeps['files']): Promise<string[]> {
  const photos = await files.listAllPhotos();
  const covers = await files.listCacheFiles?.('recipe-covers') ?? [];
  return [...photos, ...covers.filter(path => /^recipe-covers\/r[a-f0-9]{8}-[a-f0-9]{24}\.webp(?:\.[a-f0-9-]{36}\.part)?$/.test(path))];
}

async function finishFiles(deps: ClearDeps, progress: Progress, syncMode?: ClearSyncMode): Promise<void> {
  if (progress.completed) { setCleanupPending(false); return; }
  setCleanupPending(true);
  const remaining = parsePaths(progress.paths_json);
  if (!remaining) {
    logger.error('data_clear.manifest_corrupt');
    throw new Error('照片清理清单无效，待重建');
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
    await retryUploadJpegCleanup();
    // On restart the in-memory deletes are gone, but the temp directories still exist.
    await deps.files.clearTemporaryCache?.();
    // Boolean per-file existence checks may also mask an access failure. Completion
    // requires a fresh, complete directory scan, not merely an exhausted old manifest.
    const residual = await listClearFiles(deps.files);
    if (residual.length) {
      await deps.db.runAsync('UPDATE data_clear_progress SET paths_json=? WHERE id=1', [JSON.stringify(residual)]);
      throw new Error('photo cleanup remains pending');
    }
    const generationCompleted = await deps.db.getFirstAsync(
      'SELECT 1 FROM sync_state WHERE reset_pending=? AND generation=0', [GENERATION_CLEANUP_PENDING]);
    if (syncMode || generationCompleted) {
      await deps.db.transaction(async tx => {
        if (syncMode) await applyClearedState(tx, syncMode, deps.now());
        await tx.runAsync("UPDATE sync_state SET reset_pending=0,last_status='idle',last_error=NULL,retry_after=0,failures=0 WHERE reset_pending=? AND generation=0", [GENERATION_CLEANUP_PENDING]);
        await tx.runAsync('UPDATE data_clear_progress SET completed=1 WHERE id=1');
      });
    } else await deps.db.runAsync('UPDATE data_clear_progress SET completed=1 WHERE id=1');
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
const scanMarkers: Record<ClearSyncMode, string> = {
  local: SCAN_PENDING, cloud_reset: CLOUD_SCAN_PENDING, generation_changed: GENERATION_SCAN_PENDING,
};

async function applyClearedState(tx: SqlExecutor, syncMode: ClearSyncMode, now: number): Promise<void> {
  await tx.runAsync(`UPDATE sync_state SET cursor=0,generation=CASE WHEN ?='cloud_reset' THEN generation ELSE 0 END,
    bootstrap_snapshot_id=NULL,bootstrap_offset=0,bootstrap_complete=0,bootstrap_manifest_json=NULL,bootstrap_seed_table=0,bootstrap_seed_after=NULL,
    disabled=?,reset_pending=?,reset_operation_id=CASE WHEN ?='cloud_reset' THEN reset_operation_id ELSE NULL END,
    last_status=?,last_error=NULL,retry_after=CASE WHEN ?='cloud_reset' THEN retry_after ELSE 0 END,failures=0,updated_at=? WHERE id=1`,
  [syncMode, syncMode === 'local' ? 1 : 0,
    syncMode === 'cloud_reset' ? 2 : syncMode === 'generation_changed' ? GENERATION_CLEANUP_PENDING : 0,
    syncMode, syncMode === 'cloud_reset' ? 'reset_pending' : 'idle', syncMode, now]);
}

async function scanAndClear(deps: ClearDeps, rollback?: { prior: Progress | null }, syncMode: ClearSyncMode = 'local'): Promise<void> {
  const pendingMarker = scanMarkers[syncMode];
  let paths: string[];
  try { paths = await listClearFiles(deps.files); }
  catch (error) { setCleanupPending(true); throw error; }
  try {
    await deps.db.transaction(async tx => {
      await tx.runAsync('INSERT OR REPLACE INTO data_clear_progress(id,paths_json,completed) VALUES(1,?,0)', [JSON.stringify(paths)]);
      await deleteBusinessData(tx);
      await applyClearedState(tx, syncMode, deps.now());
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
export async function clearAllData(rawDeps: ClearInputDeps, options: { syncMode?: ClearSyncMode } = {}): Promise<void> {
  const deps: ClearDeps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
  clearPreparedImageCache();
  const syncMode = options.syncMode ?? 'local';
  const pendingMarker = scanMarkers[syncMode];
  const clearing = withMaintenance(async () => {
    setCleanupPending(true);
    // An active queue can enter its ordinary preparation path while draining.
    clearPreparedImageCache();
    const prior = await deps.db.getFirstAsync<Progress>('SELECT * FROM data_clear_progress WHERE id=1');
    if (prior && !prior.completed) {
      if (parsePaths(prior.paths_json)) {
        await finishFiles(deps, prior, syncMode);
      } else {
        await deps.db.runAsync('UPDATE data_clear_progress SET paths_json=? WHERE id=1', [pendingMarker]);
        await scanAndClear(deps, undefined, syncMode);
      }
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
export async function resumeDataClear(rawDeps: ClearInputDeps): Promise<boolean> {
  const deps: ClearDeps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
  return withMaintenance(async () => {
    let progress: Progress | null;
    let reset: { reset_pending: number } | null = null;
    try {
      progress = await deps.db.getFirstAsync<Progress>('SELECT * FROM data_clear_progress WHERE id=1');
      if (!progress || progress.completed) {
        reset = await deps.db.getFirstAsync(`SELECT reset_pending FROM sync_state WHERE id=1
          AND (reset_pending=? OR (reset_pending=1 AND reset_operation_id<>''))`, [GENERATION_CLEANUP_PENDING]);
      }
    }
    catch (error) { setCleanupPending(true); throw error; }
    if (reset) {
      // Sync persists its reset fence before entering the file/DB clear protocol.
      // Resume that local work before exposing the dataset, even with sync deferred or offline.
      const mode = reset.reset_pending === GENERATION_CLEANUP_PENDING ? 'generation_changed' : 'cloud_reset';
      clearPreparedImageCache();
      setCleanupPending(true);
      abortAllJobs();
      await deps.db.runAsync('INSERT OR REPLACE INTO data_clear_progress(id,paths_json,completed) VALUES(1,?,0)', [scanMarkers[mode]]);
      await scanAndClear(deps, undefined, mode);
      return true;
    }
    // A confirmed absent intent resolves an earlier uncertain, uncommitted write.
    if (!progress) { setCleanupPending(false); return false; }
    if (!progress.completed && !parsePaths(progress.paths_json)) {
      abortAllJobs();
      const syncMode = (Object.keys(scanMarkers) as ClearSyncMode[]).find(mode => scanMarkers[mode] === progress.paths_json);
      const state = syncMode ? null : await deps.db.getFirstAsync<{ reset_pending: number }>('SELECT reset_pending FROM sync_state WHERE id=1');
      const recoveryMode = syncMode ?? (state?.reset_pending === GENERATION_CLEANUP_PENDING ? 'generation_changed' : state?.reset_pending ? 'cloud_reset' : 'local');
      await scanAndClear(deps, undefined, recoveryMode);
    } else await finishFiles(deps, progress);
    const seen = await deps.db.getFirstAsync("SELECT key FROM app_settings WHERE key='health_onboarding_seen'");
    if (seen) { await deps.db.runAsync('DELETE FROM data_clear_progress WHERE id=1'); return false; }
    return true;
  });
}
