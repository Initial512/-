import type { AppDeps } from './deps.ts';
import { clearPreparedImageCache } from '../infrastructure/photos/preparedImageCache.ts';

export async function clearCache({ recipeCatalog, files }: Pick<AppDeps, 'recipeCatalog' | 'files'>): Promise<void> {
  clearPreparedImageCache();
  await Promise.all([recipeCatalog?.clearCache(), files.clearTemporaryCache?.()]);
}
