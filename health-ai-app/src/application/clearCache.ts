import type { AppDeps } from './deps.ts';
import { withMaintenance, withPhotoScan } from '../infrastructure/maintenanceLock.ts';
import { listReferencedPhotoPaths } from '../infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope } from '../infrastructure/persistence/sqlDatabase.ts';
import { thumbRelativePath } from '../domain/photos/photoPaths.ts';
import { PHOTO_TMP_DIR } from '../infrastructure/photos/photoStore.ts';
import { clearPreparedImageCache } from '../infrastructure/photos/preparedImageCache.ts';

type CacheDeps = Pick<AppDeps, 'recipeCatalog' | 'files' | 'photoCloud' | 'db'>;
async function temporaryFiles({ db, files }: CacheDeps, remove: boolean) {
  const paths = await files.listCacheFiles?.(PHOTO_TMP_DIR) ?? [];
  if (!paths.length) return 0;
  const referenced = new Set((await listReferencedPhotoPaths(createDatabaseScope(db))).flatMap(path => [path, thumbRelativePath(path)]));
  let bytes = 0;
  for (const path of paths) {
    if (referenced.has(path) || !await files.exists(path)) continue;
    if (remove) await files.remove(path);
    else bytes += await files.size(path);
  }
  return bytes;
}

export async function cacheSize(deps: CacheDeps): Promise<number> {
  const { recipeCatalog, files, photoCloud } = deps;
  const confirmation = await photoCloud?.confirmedCache(false);
  const sizes = await Promise.all([
    recipeCatalog?.cacheBytes(), files.temporaryCacheBytes?.(),
    withPhotoScan(() => temporaryFiles(deps, false)), photoCloud?.processCache(confirmation ?? null, false),
  ]);
  return sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0);
}

export async function clearCache(deps: CacheDeps): Promise<void> {
  const { recipeCatalog, files, photoCloud } = deps;
  await withMaintenance(async () => {
    const confirmation = await photoCloud?.confirmedCache();
    clearPreparedImageCache();
    const results = await Promise.allSettled([
      recipeCatalog?.clearCache(), files.clearTemporaryCache?.(), temporaryFiles(deps, true),
      photoCloud?.processCache(confirmation ?? null, true),
    ]);
    if (results.some(result => result.status === 'rejected')) throw new Error('缓存清理未完成');
  });
}
