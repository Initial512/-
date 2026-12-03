import { fetch as expoFetch } from 'expo/fetch';
import { accountApiUrl, GATEWAY_TEST_APPLICATION_ID, isAccountDevelopmentEnabled, isManagedGatewayBuild, isManagedGatewayEnabled, isWebAccountPreview } from '../config/accountFlags.ts';
import { hasCurrentAgreements } from '../application/accounts/agreements.ts';
import { createVisionGateway } from '../application/accounts/visionGateway.ts';
import { AccountError } from '../application/accounts/api.ts';
import { createRemoteRecipeCatalog } from '../infrastructure/recipes/remoteCatalog.ts';
import { readNativeConfiguration, nativeApplicationId } from '../../modules/native-config/index.ts';
import { createRecoveryCoordinator } from '../application/recoveryCoordinator.ts';
/**
 * 组合根：把 Expo 原生实现注入应用层。仅在 App 运行时使用，单测不加载本文件。
 */
import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';

import type { AppDeps } from '../application/deps.ts';
import { currentTzOffsetMinutes } from '../domain/time/statisticsDate.ts';
import { openHealthDatabase } from '../infrastructure/persistence/expoSqlite.ts';
import { expoFileOps } from '../infrastructure/photos/expoFileOps.ts';
import { prepareImageForUpload } from '../infrastructure/photos/imagePrep.ts';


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
  const webPreview = isWebAccountPreview();
  const managedGateway = !webPreview && isManagedGatewayBuild(nativeApplicationId);
  if (!webPreview && (isManagedGatewayEnabled() || nativeApplicationId === GATEWAY_TEST_APPLICATION_ID)
      && (!managedGateway || !accountApiUrl())) {
    throw new Error('托管构建的包名或 HTTPS 地址配置无效');
  }
  const accounts = webPreview || managedGateway || isAccountDevelopmentEnabled() ? await import('../infrastructure/accounts/nativeRuntime.ts') : null;
  const scoped = accounts?.currentAccountDatasetDeps() ?? null;
  const visionGateway = managedGateway && accounts && scoped ? (() => {
    const session = accounts.accountSession;
    const identity = () => session.state.user?.status === 'active' && session.state.user.id === scoped.ownerUserId
      && session.state.phase === 'ready' && hasCurrentAgreements(session.state.user.agreements) ? scoped.ownerUserId : null;
    return createVisionGateway(identity, async (path, body, method, signal, onHttpStart, onHttpStatus) => {
      if (!identity()) throw new AccountError(401, 'account_mismatch');
      return session.authorized(path, body, method, onHttpStatus, scoped.ownerUserId, signal, onHttpStart);
    }, true, { recognitionWait: true });
  })() : undefined;
  const db = scoped?.db ?? await openHealthDatabase();
  return {
    db,
    recovery: createRecoveryCoordinator(scoped?.uninstrumentedDb ?? db, readNativeConfiguration),
    files: scoped?.files ?? expoFileOps,
    visionGateway,
    sync: scoped?.sync,
    photoCloud: scoped?.photoCloud,
    pollingActivity: {
      isActive: () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
      subscribe: listener => {
        const subscription = AppState.addEventListener('change', listener);
        return () => subscription.remove();
      },
    },
    recipeCatalog: managedGateway ? createRemoteRecipeCatalog(scoped?.uninstrumentedDb ?? db, accountApiUrl(), isOnlineNow, expoFetch as typeof fetch, Date.now, scoped?.files ?? expoFileOps) : undefined,
    ...(scoped ? { canCreateHealthProfile: scoped.canCreateHealthProfile } : {}),
    newId: () => Crypto.randomUUID(),
    now: () => Date.now(),
    tzOffsetMin: () => currentTzOffsetMinutes(),
    isOnline: webPreview ? async () => false : isOnlineNow,
    prepareImage: prepareImageForUpload,
  };
}
