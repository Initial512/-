import type { AppDeps } from './deps.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { cancelMealInTransaction, canDiscardForRetake, listReferencedPhotoPaths } from '../infrastructure/persistence/mealRepository.ts';
import { removePhotoFilesWithResult } from '../infrastructure/photos/photoStore.ts';
import { thumbRelativePath } from '../domain/photos/photoPaths.ts';
import { createDatabaseScope, type SqlDatabase, type SqlDatabaseSource, type SqlExecutor } from '../infrastructure/persistence/sqlDatabase.ts';

const TERMINAL_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function pendingRetake(db: SqlDatabaseSource, mealId: string) {
  return createDatabaseScope(db).getFirstAsync<{ operation_id: string; last_error: string | null }>(
    "SELECT operation_id,last_error FROM retake_operations WHERE status='pending' AND (old_meal_id=? OR new_meal_id=?) ORDER BY created_at LIMIT 1",
    [mealId, mealId],
  );
}

export type KeepRetakeResult = 'kept' | 'already_replaced' | 'unavailable';

export async function keepRetakeRecords(rawDeps: AppDeps, operationId: string): Promise<KeepRetakeResult> {
  const deps: AppDeps<SqlDatabase> = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
  let result: KeepRetakeResult = 'unavailable';
  await deps.db.transaction(async tx => {
    // The first committed decision wins. A stale click cannot undo completed recovery.
    const update = await tx.runAsync(
      `UPDATE retake_operations SET status='failed',last_error='kept_both',updated_at=?
       WHERE operation_id=? AND status='pending'
         AND EXISTS (SELECT 1 FROM meals WHERE id=old_meal_id AND deleted_at IS NULL)
         AND EXISTS (SELECT 1 FROM meals WHERE id=new_meal_id AND deleted_at IS NULL)`,
      [deps.now(), operationId],
    );
    if (update.changes === 1) { result = 'kept'; return; }
    const operation = await tx.getFirstAsync<{ status: string; last_error: string | null; live_meals: number }>(
      `SELECT status,last_error,(SELECT COUNT(*) FROM meals WHERE id IN (old_meal_id,new_meal_id)
         AND deleted_at IS NULL) AS live_meals FROM retake_operations WHERE operation_id=?`, [operationId],
    );
    if (operation?.status === 'completed') result = 'already_replaced';
    else if (operation?.last_error === 'kept_both' && operation.live_meals === 2) result = 'kept';
  });
  return result;
}

type RetakeTarget = {
  operation: { old_meal_id: string; new_meal_id: string; photo_id: string; job_id: string };
  replacement: { relative_path: string; byte_size: number; sha256: string } | null;
};
async function readRetakeTarget(db: SqlExecutor, operationId: string): Promise<RetakeTarget | null> {
  const operation = await db.getFirstAsync<RetakeTarget['operation']>(
    "SELECT old_meal_id, new_meal_id, photo_id, job_id FROM retake_operations WHERE operation_id=? AND status='pending'", [operationId],
  );
  if (!operation) return null;
  const replacement = await db.getFirstAsync<NonNullable<RetakeTarget['replacement']>>(
    `SELECT p.relative_path, p.byte_size, p.sha256 FROM meals m
     JOIN meal_photos p ON p.meal_id=m.id
     JOIN ai_jobs j ON j.meal_id=m.id AND j.photo_id=p.id
     WHERE m.id=? AND m.client_op_id=? AND m.deleted_at IS NULL AND p.id=? AND j.id=? AND p.status='local_saved'`,
    [operation.new_meal_id, operationId, operation.photo_id, operation.job_id],
  );
  return { operation, replacement };
}
async function replacementFilesComplete(deps: AppDeps, r: NonNullable<RetakeTarget['replacement']>): Promise<boolean> {
  const thumb = thumbRelativePath(r.relative_path);
  return await deps.files.exists(r.relative_path) && await deps.files.exists(thumb)
    && await deps.files.size(r.relative_path) === r.byte_size && await deps.files.size(thumb) > 0
    && await deps.files.sha256(r.relative_path) === r.sha256;
}

export async function finishRetake(rawDeps: AppDeps, operationId: string): Promise<void> {
  const deps: AppDeps<SqlDatabase> = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
  const now = deps.now();
  let paths: string[] = [];
  try {
    // 文件校验（exists / size / sha256）放在写事务之前：它们是原生 IO，放进 BEGIN IMMEDIATE 会挡住所有本地读写。
    // 照片落盘后同一路径不再改写，事务内只需重读记录、确认与校验时是同一份文件。
    const checked = await readRetakeTarget(deps.db, operationId);
    if (!checked) return;
    const filesOk = checked.replacement ? await replacementFilesComplete(deps, checked.replacement) : false;
    await deps.db.transaction(async tx => {
      const current = await readRetakeTarget(tx, operationId);
      if (!current) return;
      const { operation, replacement } = current;
      let status = 'completed';
      let error: string | null = null;
      if (!replacement) {
        status = 'failed';
        error = 'replacement_records_missing';
      } else if (!filesOk || replacement.relative_path !== checked.replacement?.relative_path
        || replacement.byte_size !== checked.replacement.byte_size || replacement.sha256 !== checked.replacement.sha256) {
        status = 'pending';
        error = 'replacement_files_incomplete';
      } else {
        const old = await tx.getFirstAsync<{id: string}>('SELECT id FROM meals WHERE id=? AND deleted_at IS NULL', [operation.old_meal_id]);
        if (old) {
          if (await canDiscardForRetake(tx, old.id)) paths = await cancelMealInTransaction(tx, old.id, now);
          else {
            status = 'pending';
            error = 'original_not_discardable';
          }
        }
      }
      // Logical deletion and completion commit together. File deletion is recoverable by the orphan scan.
      await tx.runAsync('UPDATE retake_operations SET status=?, last_error=?, attempts=attempts+1, updated_at=? WHERE operation_id=?',
        [status, error, now, operationId]);
    });
  } catch {
    await deps.db.runAsync(
      "UPDATE retake_operations SET last_error='retryable_io_or_db', attempts=attempts+1, updated_at=? WHERE operation_id=? AND status='pending'",
      [now, operationId],
    ).catch(() => undefined);
    logger.warn('retake.recovery_retry');
    return;
  }
  if (!paths.length) return;
  try {
    const referenced = new Set((await listReferencedPhotoPaths(deps.db)).flatMap(path => [path, thumbRelativePath(path)]));
    await Promise.all(paths.map(path => removePhotoFilesWithResult(deps.files, path, referenced)));
  } catch {
    logger.warn('retake.file_cleanup_deferred');
  }
}

export async function recoverRetakes(rawDeps: AppDeps): Promise<void> {
  const deps: AppDeps<SqlDatabase> = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
  const pending = await deps.db.getAllAsync<{operation_id: string}>(
    "SELECT operation_id FROM retake_operations WHERE status='pending' ORDER BY updated_at",
  );
  for (const operation of pending) await finishRetake(deps, operation.operation_id);
  await deps.db.runAsync(
    "DELETE FROM retake_operations WHERE status IN ('completed','failed') AND updated_at < ?",
    [deps.now() - TERMINAL_RETENTION_MS],
  );
}
