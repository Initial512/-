import type { PreparedImageLike } from '../../application/deps.ts';

const images = new Map<string, PreparedImageLike>();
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
  images.clear();
  size = 0;
}

export function invalidatePreparedImage(fileUri: string): void {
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
  while (images.size >= MAX_IMAGES || size + bytes > MAX_BYTES) {
    const oldest = images.keys().next().value;
    if (oldest === undefined) break;
    invalidatePreparedImage(oldest);
  }
  images.set(fileUri, image);
  size += bytes;
}
