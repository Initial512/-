import type { PreparedImageLike } from '../../application/deps.ts';

const images = new Map<string, PreparedImageLike>();
const inflight = new Map<string, { work: Promise<PreparedImageLike>; fence: PreparedImageFence }>();
const pendingJpegDeletes = new Map<string, () => Promise<void>>();
let size = 0;
let generation = 0;
const MAX_IMAGES = 2;
const MAX_BYTES = 8 * 1024 * 1024;

export interface PreparedImageFence {
  invalidated: boolean;
  generation: number;
}

export function preparedImageFence(): PreparedImageFence {
  return { invalidated: false, generation };
}

export function clearPreparedImageCache(): void {
  generation++;
  for (const pending of inflight.values()) pending.fence.invalidated = true;
  inflight.clear();
  images.clear();
  size = 0;
}

/** A usable upload can survive a temporary delete failure. Data clear retries it before reporting success. */
export async function cleanupUploadJpeg(uri: string, remove: () => Promise<void>): Promise<void> {
  try {
    await remove();
    pendingJpegDeletes.delete(uri);
  } catch {
    pendingJpegDeletes.set(uri, remove);
  }
}

export async function retryUploadJpegCleanup(): Promise<void> {
  for (const [uri, remove] of pendingJpegDeletes) {
    await remove();
    pendingJpegDeletes.delete(uri);
  }
}

export function invalidatePreparedImage(fileUri: string): void {
  const pending = inflight.get(fileUri);
  if (pending) pending.fence.invalidated = true;
  inflight.delete(fileUri);
  discardCached(fileUri);
}

function discardCached(fileUri: string): void {
  const cached = images.get(fileUri);
  if (!cached) return;
  size -= cached.base64.length;
  images.delete(fileUri);
}

export function cachedPreparedImage(fileUri: string): PreparedImageLike | undefined {
  const cached = images.get(fileUri);
  if (!cached) return undefined;
  images.delete(fileUri);
  images.set(fileUri, cached);
  return cached;
}

export function cachePreparedImage(fileUri: string, image: PreparedImageLike, fence: PreparedImageFence): void {
  if (fence.invalidated || fence.generation !== generation) return;
  const bytes = image.base64.length;
  if (bytes > MAX_BYTES) return;
  discardCached(fileUri);
  while (images.size >= MAX_IMAGES || size + bytes > MAX_BYTES) {
    const oldest = images.keys().next().value;
    if (oldest === undefined) break;
    discardCached(oldest);
  }
  images.set(fileUri, image);
  size += bytes;
}


export async function prepareCachedImage(fileUri: string, prepare: () => Promise<PreparedImageLike>): Promise<PreparedImageLike> {
  const cached = cachedPreparedImage(fileUri);
  if (cached) return cached;
  const pending = inflight.get(fileUri);
  if (pending) return pending.work;
  const fence = preparedImageFence();
  const work = prepare().then(image => {
    cachePreparedImage(fileUri, image, fence);
    return image;
  });
  inflight.set(fileUri, { work, fence });
  try { return await work; }
  finally { if (inflight.get(fileUri)?.work === work) inflight.delete(fileUri); }
}
