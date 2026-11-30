import { withLocalActivity } from '../infrastructure/maintenanceLock.ts';
import type { AppDeps } from './deps.ts';
import type { SubmitPhotoInput } from './submitPhoto.ts';
import { persistPhoto, removePhotoFiles } from '../infrastructure/photos/photoStore.ts';
import { assertMealCanChangePhotos } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { APPEND_PREFIX } from '../domain/meals/appendOperation.ts';
import { officialPhoto } from '../infrastructure/persistence/jobFilters.ts';
import { PROMPT_VERSION } from '../infrastructure/deepseek/config.ts';
import { createDatabaseScope, type SqlDatabase } from '../infrastructure/persistence/sqlDatabase.ts';

type Result = { created: boolean; mealId: string; jobId: string };
const inFlight = new Map<string, Promise<Result>>();
export function appendMealPhoto(deps: AppDeps, input: SubmitPhotoInput & { mealId: string }): Promise<Result> {
  const key = `${input.mealId}:${input.clientOpId}`;
  const pending = inFlight.get(key);
  if (pending) return pending.then(r => ({ ...r, created: false }));
  const promise = withLocalActivity(() => save(deps, input), true).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}
async function save(rawDeps: AppDeps, input: SubmitPhotoInput & { mealId: string }): Promise<Result> {
  const deps: AppDeps<SqlDatabase> = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
  const key = `${APPEND_PREFIX}${encodeURIComponent(input.mealId)}:${encodeURIComponent(input.clientOpId)}`;
  const existing = await deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE idempotency_key=?', [key]);
  if (existing) return { created: false, mealId: input.mealId, jobId: existing.id };
  // 旧版无来源字段的食物无法安全复制到新 revision；在保存照片/授权前给出明确失败。
  const missingSource = await deps.db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) n FROM food_items
     WHERE meal_id=? AND meal_revision=(SELECT revision FROM meals WHERE id=?) AND status='active'
       AND (source_photo_id IS NULL OR source_job_id IS NULL OR candidate_index IS NULL OR candidate_index < 0)`,
    [input.mealId, input.mealId]);
  if ((missingSource?.n ?? 0) > 0) throw new Error('旧记录缺少食物来源，暂不支持追加照片；原记录保持不变');
  const photoId = deps.newId();
  const photo = await persistPhoto(deps.files, input.sourceUri, photoId);
  let result: Result = { created: false, mealId: input.mealId, jobId: '' };
  try {
    await deps.db.transaction(async tx => {
      const duplicate = await tx.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE idempotency_key=?', [key]);
      if (duplicate) { result.jobId = duplicate.id; return; }
      await assertMealCanChangePhotos(tx, input.mealId);
      const count = await tx.getFirstAsync<{ n: number; latest: number | null }>(`SELECT count(*) n, MAX(created_at) latest FROM meal_photos p WHERE meal_id=? AND status!='deleted' AND ${officialPhoto('p')}`, [input.mealId]);
      if ((count?.n ?? 0) >= 5) throw new Error('每餐最多 5 张照片');
      const now = deps.now();
      const jobId = deps.newId();
      const previousJob = await tx.getFirstAsync<{ latest: number | null }>('SELECT MAX(created_at) latest FROM ai_jobs WHERE meal_id=?', [input.mealId]);
      const jobOrder = Math.max(now, (previousJob?.latest ?? now - 1) + 1);
      // Use a stable append order even if the device clock moved back or both inserts share a millisecond.
      const photoOrder = Math.max(now, (count?.latest ?? now - 1) + 1);
      await tx.runAsync(`INSERT INTO meal_photos (id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
        VALUES (?,?,?,?,?,?,?,?,'local_saved',?)`, [photoId, input.mealId, photo.relativePath, photo.sha256, photo.byteSize, input.width, input.height, input.captureSource, photoOrder]);
      await tx.runAsync(`INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,created_at,updated_at)
        VALUES (?,?,'recognize_photo',?,?,'queued',0,?,?,?,?)`, [jobId, key, input.mealId, photoId, now, PROMPT_VERSION, jobOrder, now]);
      result = { created: true, mealId: input.mealId, jobId };
    });
    if (!result.created) await removePhotoFiles(deps.files, photo.relativePath);
    return result;
  } catch (error) {
    await removePhotoFiles(deps.files, photo.relativePath).catch(() => undefined);
    throw error;
  }
}
