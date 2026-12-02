import { Platform } from 'react-native';
import { photoTempModule } from '../../../modules/photo-temp/index.ts';

let initialized: Promise<unknown> | undefined;
const pendingRelease = new Set<string>();

export async function getAndroidPhotoTemp() {
  const native = photoTempModule;
  if (!native || typeof native.pickImages !== 'function' || typeof native.saveImageRef !== 'function') {
    throw new Error('当前 Android 安装包不支持受控照片存储');
  }
  initialized ??= native.initialize().catch(error => { initialized = undefined; throw error; });
  await initialized;
  for (const id of pendingRelease) await releaseAndroidPhoto(id);
  return native;
}

export async function releaseAndroidPhoto(fileId?: string, requireDeletion = false): Promise<void> {
  if (!fileId || !photoTempModule) return;
  try {
    const result = await photoTempModule.release(fileId);
    if (result.deleted || result.status === 'unknown_file_id') pendingRelease.delete(fileId);
    else pendingRelease.add(fileId);
  } catch {
    pendingRelease.add(fileId);
  }
  if (requireDeletion && pendingRelease.has(fileId)) throw new Error('temporary_cache_cleanup_failed');
}

export async function recoverAndroidPhotoTemp(): Promise<void> {
  if (Platform.OS !== 'android' || !photoTempModule) return;
  const { failures } = await photoTempModule.recoverStaleSessions();
  if (failures) throw new Error('temporary_cache_cleanup_failed');
}

export async function androidPhotoCacheBytes(): Promise<number> {
  return Platform.OS === 'android' ? await photoTempModule?.staleCacheBytes?.() ?? 0 : 0;
}

export async function clearAndroidPhotoCache(): Promise<void> {
  if (photoTempModule?.staleCacheBytes) await recoverAndroidPhotoTemp();
}
