import type { ClaimedJob } from '../infrastructure/persistence/mealRepository.ts';
import type { SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';
import { cachedPreparedImage, invalidatePreparedImage } from '../infrastructure/photos/preparedImageCache.ts';
import { isMaintenanceActive, withLocalActivity } from '../infrastructure/maintenanceLock.ts';
import type { AppDeps } from './deps.ts';
import { markRecognitionTiming } from './recognitionTiming.ts';

export type QueuedUploadPhoto = Pick<ClaimedJob, 'mealId' | 'photoId' | 'relativePath'>;
type Target = { deps: AppDeps; jobId: string; photo?: QueuedUploadPhoto; identity?: string | null };
type Posted = { target: Target; identity: string; signal?: AbortSignal; preparedNext: boolean };
type Preparation = {
  target: Target;
  uri: string;
  work: Promise<{ start: number; end: number } | undefined>;
};

const targets = new Set<Target>();
let posted: Posted | undefined;
let preparation: Preparation | undefined;
let rendering = false;

/** 记录 UI 串行队列中的目标，只有刚落盘的相机照片会带上 photo。 */
export function registerQueuedUpload(deps: AppDeps, jobId: string, photo?: QueuedUploadPhoto): () => void {
  const target = { deps, jobId, photo, identity: photo ? deps.visionGateway?.identity() : undefined };
  targets.add(target);
  prepareNext();
  return () => {
    targets.delete(target);
    if (preparation?.target === target) discardPreparation();
  };
}

export function beginUploadPost(db: SqlDatabaseSource, jobId: string, identity: string, signal?: AbortSignal): void {
  if (signal?.aborted) return;
  const target = [...targets].find(entry => entry.deps.db === db && entry.jobId === jobId);
  if (target?.photo && target.identity === identity) {
    posted = { target, identity, signal, preparedNext: false };
    prepareNext();
  }
}

export function endUploadPost(): void {
  posted = undefined;
}

function prepareNext(): void {
  const current = posted;
  if (!current || current.preparedNext || preparation || rendering || current.signal?.aborted || isMaintenanceActive()) return;
  const next = [...targets].find(entry => entry.deps.db === current.target.deps.db && entry !== current.target);
  if (!next?.photo || next.identity !== current.identity
      || next.deps.visionGateway !== current.target.deps.visionGateway) return;
  current.preparedNext = true;
  let uri: string;
  try { uri = next.deps.files.toUri(next.photo.relativePath); }
  catch { return; }
  rendering = true;
  // Data clear drains the encoder through its temporary-file cleanup.
  const work = withLocalActivity(() => Promise.resolve().then(async () => {
    if (preparation?.work !== work || posted !== current || current.signal?.aborted
        || next.deps.visionGateway?.identity() !== current.identity || isMaintenanceActive()) return;
    const start = performance.now();
    await next.deps.prepareImage(uri);
    return { start, end: performance.now() };
  })).catch(() => undefined).finally(() => { rendering = false; });
  // 只保存准备状态，JPEG 仍由原有的限量缓存持有。
  preparation = { target: next, uri, work };
}

function discardPreparation(): void {
  if (!preparation) return;
  invalidatePreparedImage(preparation.uri);
  preparation = undefined;
}

export function abortQueuedUploads(mealId?: string): void {
  for (const target of targets) {
    if (!mealId || target.photo?.mealId === mealId) targets.delete(target);
  }
  if (!mealId || preparation?.target.photo?.mealId === mealId) discardPreparation();
}

export async function prepareJobUpload(deps: AppDeps, db: SqlDatabaseSource, job: ClaimedJob, identity: string) {
  const uri = deps.files.toUri(job.relativePath);
  const warm = preparation;
  if (warm && (warm.target.jobId === job.jobId || warm.uri === uri)) {
    const { target } = warm;
    if (target.deps.db === db && target.deps.visionGateway === deps.visionGateway && target.identity === identity
        && target.jobId === job.jobId && target.photo?.mealId === job.mealId && target.photo.photoId === job.photoId
        && target.photo.relativePath === job.relativePath && warm.uri === uri) {
      const time = await warm.work;
      if (preparation === warm && deps.visionGateway?.identity() === identity) {
        preparation = undefined;
        const image = time && cachedPreparedImage(uri);
        if (image) {
          markRecognitionTiming(db, job.jobId, 'prepareStarted', time.start);
          markRecognitionTiming(db, job.jobId, 'photoPrepared', time.end);
          return image;
        }
      }
    }
    if (preparation === warm) discardPreparation();
  }
  markRecognitionTiming(db, job.jobId, 'prepareStarted');
  const image = await deps.prepareImage(uri);
  markRecognitionTiming(db, job.jobId, 'photoPrepared');
  return image;
}
