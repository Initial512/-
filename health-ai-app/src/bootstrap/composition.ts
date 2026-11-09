import { initializeDeepSeekTransport } from '../infrastructure/deepseek/transportGate.ts';
import { readNativeConfiguration, nativeApplicationId } from '../../modules/native-config/index.ts';
import { createRecoveryCoordinator } from '../application/recoveryCoordinator.ts';
/**
 * 组合根：把 Expo 原生实现注入应用层。仅在 App 运行时使用，单测不加载本文件。
 */
import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';

import type { AppDeps } from '../application/deps.ts';
import { currentTzOffsetMinutes } from '../domain/time/statisticsDate.ts';
import { openHealthDatabase } from '../infrastructure/persistence/expoSqlite.ts';
import { expoFileOps } from '../infrastructure/photos/expoFileOps.ts';
import { prepareImageForUpload } from '../infrastructure/photos/imagePrep.ts';
import { createApiKeyStore } from '../infrastructure/secrets/apiKeyStore.ts';
import { expoSecureStorage } from '../infrastructure/secrets/expoSecureStorage.ts';
import { isSingleRequestTestMode, SINGLE_REQUEST_APPLICATION_ID } from '../config/featureFlags.ts';

initializeDeepSeekTransport(nativeApplicationId);

export async function isOnlineNow(): Promise<boolean> {
  try {
    const s = await Network.getNetworkStateAsync();
    // isInternetReachable 在部分设备上可能为 undefined，此时以 isConnected 为准
    return s.isConnected === true && s.isInternetReachable !== false;
  } catch {
    return true; // 无法判断时交给请求本身判定（会被分类为 network 错误）
  }
}

export async function createAppDeps(): Promise<AppDeps> {
  if (isSingleRequestTestMode() !== (nativeApplicationId === SINGLE_REQUEST_APPLICATION_ID)) {
    throw new Error('单次请求构建与 Android 包名不匹配');
  }
  const db = await openHealthDatabase();
  return {
    db,
    recovery: createRecoveryCoordinator(db, readNativeConfiguration),
    files: expoFileOps,
    keys: createApiKeyStore(expoSecureStorage, () => Crypto.randomUUID()),
    newId: () => Crypto.randomUUID(),
    now: () => Date.now(),
    tzOffsetMin: () => currentTzOffsetMinutes(),
    isOnline: isOnlineNow,
    prepareImage: prepareImageForUpload,
  };
}
