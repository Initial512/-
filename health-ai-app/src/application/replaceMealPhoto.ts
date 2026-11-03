import { withLocalActivity } from './maintenanceLock.ts';
import { loadFoodAttribution } from '../infrastructure/persistence/foodAttributionRepository.ts';
import type { AppDeps } from './deps.ts';
import type { SubmitPhotoInput } from './submitPhoto.ts';
import { persistPhoto } from '../infrastructure/photos/photoStore.ts';
import { assertMealCanChangePhotos } from '../infrastructure/persistence/appendPhotoRepository.ts';
import { REPLACE_PREFIX, officialPhoto, resolveReplace, replaceReview, type ReplaceSelection } from '../infrastructure/persistence/replacePhotoRepository.ts';
import { PROMPT_VERSION } from '../infrastructure/deepseek/config.ts';

type Result = { created: boolean; mealId: string; jobId: string };
const inFlight = new Map<string, Promise<Result>>();
export function replaceMealPhoto(deps: AppDeps, input: SubmitPhotoInput & { mealId: string; targetPhotoId: string }): Promise<Result> {
  const key = `${input.mealId}:${input.clientOpId}`;
  const pending = inFlight.get(key);
  if (pending) return pending.then(r => ({ ...r, created: false }));
  const promise = withLocalActivity(() => save(deps, input)).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}
async function save(deps: AppDeps, input: SubmitPhotoInput & { mealId: string; targetPhotoId: string }): Promise<Result> {
  const key = `${REPLACE_PREFIX}${encodeURIComponent(input.mealId)}:${encodeURIComponent(input.clientOpId)}`;
  const existing = await deps.db.getFirstAsync<{ id: string; deleted_at: number | null }>('SELECT j.id,m.deleted_at FROM ai_jobs j JOIN meals m ON m.id=j.meal_id WHERE j.idempotency_key=?', [key]);
  if (existing?.deleted_at != null) throw new Error('记录已删除，无法换图');
  if (existing) return { created: false, mealId: input.mealId, jobId: existing.id };
  const photoId = deps.newId();
  const photo = await persistPhoto(deps.files, input.sourceUri, photoId);
  let result: Result = { created: false, mealId: input.mealId, jobId: '' };
  try {
    await deps.db.transaction(async tx => {
      const duplicate = await tx.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE idempotency_key=?', [key]);
      if (duplicate) {
        if (!await tx.getFirstAsync('SELECT id FROM meals WHERE id=? AND deleted_at IS NULL', [input.mealId])) throw new Error('记录已删除，无法换图');
        result.jobId = duplicate.id; return;
      }
      await assertMealCanChangePhotos(tx, input.mealId);
      const photos = await tx.getAllAsync<{ id: string }>(`SELECT p.id FROM meal_photos p WHERE p.meal_id=? AND p.status!='deleted' AND ${officialPhoto('p')}`, [input.mealId]);
      if (!photos.some(p => p.id === input.targetPhotoId)) throw new Error('目标照片已变化，请刷新');
      const meal = await tx.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=?', [input.mealId]);
      await loadFoodAttribution(tx, input.mealId, meal!.revision);
      const now = deps.now();
      const jobId = deps.newId();
      await tx.runAsync(`INSERT INTO meal_photos (id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
        VALUES (?,?,?,?,?,?,?,?,'local_saved',?)`, [photoId, input.mealId, photo.relativePath, photo.sha256, photo.byteSize, input.width, input.height, input.captureSource, now]);
      await tx.runAsync(`INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,result_json,created_at,updated_at)
        VALUES (?,?,'recognize_photo',?,?,'queued',0,?,?,?,?,?)`, [jobId, key, input.mealId, photoId, now, PROMPT_VERSION, JSON.stringify({ replace_review: { status: 'pending', baseRevision: meal!.revision, targetPhotoId: input.targetPhotoId } }), now, now]);
      result = { created: true, mealId: input.mealId, jobId };
    });
    if (!result.created) await deps.files.remove(photo.relativePath);
    return result;
  } catch (error) {
    await deps.files.remove(photo.relativePath).catch(() => undefined);
    throw error;
  }
}

async function doResolveMealReplacement(deps: AppDeps, mealId: string, jobId: string, accept: boolean, selection?: ReplaceSelection): Promise<void> {
  if (accept) {
    const job = await deps.db.getFirstAsync<{ result_json: string | null }>('SELECT result_json FROM ai_jobs WHERE id=? AND meal_id=?', [jobId, mealId]);
    if (replaceReview(job?.result_json ?? null)?.status === 'accepted') return;
    const candidate = await deps.db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE id=(SELECT photo_id FROM ai_jobs WHERE id=? AND meal_id=?)', [jobId, mealId]);
    if (candidate && !await deps.files.exists(candidate.relative_path)) throw new Error('候选照片不可用，请放弃后重新换图');
  }
  const result = await resolveReplace(deps.db, mealId, jobId, accept, deps.now(), selection);
  for (const path of result.paths) await deps.files.remove(path).catch(() => undefined);
  if (result.stale && accept) throw new Error('餐食或目标照片已变化，候选已放弃');
}

export function resolveMealReplacement(deps: AppDeps, mealId: string, jobId: string, accept: boolean, selection?: ReplaceSelection): Promise<void> {
  return withLocalActivity(() => doResolveMealReplacement(deps, mealId, jobId, accept, selection));
}
