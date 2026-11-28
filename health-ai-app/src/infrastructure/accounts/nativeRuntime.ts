import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';
import { Directory, Paths } from 'expo-file-system';
import { nativeSyncDiagnosticSink } from '../../../modules/native-config/index.ts';
import { AccountSession } from '../../application/accounts/session.ts';
import { SyntheticAccountBackend } from '../../application/accounts/mock.ts';
import { createAccountHttp } from '../../application/accounts/api.ts';
import { DatasetLease, DatasetRegistry, type Dataset } from '../../application/accounts/datasets.ts';
import { expoSecureStorage } from '../secrets/expoSecureStorage.ts';
import { API_KEY_INSTANCE_STORAGE_KEY, API_KEY_STORAGE_KEY, API_KEY_VERIFIED_STORAGE_KEY, createApiKeyStore, type SecretStorage } from '../secrets/apiKeyStore.ts';
import { createExpoFileOps } from '../photos/expoFileOps.ts';
import { createSerializedDatabase, type SqlDatabase, type SqlExecutor } from '../persistence/sqlDatabase.ts';
import { migrate } from '../persistence/migrations.ts';
import { initializeSyncState } from '../persistence/cloudSyncRepository.ts';
import { MealPhotoCloud } from '../../application/mealPhotoCloud.ts';
import { CloudSyncController, HEALTH_SYNC_CONSENT_VERSION, instrumentCloudSyncWrites } from '../../application/cloudSync.ts';
import { clearAllData, type ClearSyncMode } from '../../application/clearData.ts';
import { clearPreparedImageCache } from '../photos/preparedImageCache.ts';
import { accountApiUrl, isAccountDevelopmentEnabled, isWebAccountPreview } from '../../config/accountFlags.ts';

function wrap(raw: SQLite.SQLiteDatabase): SqlExecutor {
  return {
    execAsync: sql => raw.execAsync(sql),
    runAsync: async (sql, params = []) => ({ changes: (await raw.runAsync(sql, params)).changes }),
    getFirstAsync: <T>(sql: string, params: (string | number | null)[] = []) => raw.getFirstAsync<T>(sql, params),
    getAllAsync: <T>(sql: string, params: (string | number | null)[] = []) => raw.getAllAsync<T>(sql, params),
  };
}
function guarded<T extends object>(target: T, lease: DatasetLease, sync: string[] = []): T {
  return new Proxy(target, { get(obj, property) {
    const value: unknown = Reflect.get(obj, property);
    if (typeof value !== 'function') return value;
    return (...args: unknown[]) => {
      if (sync.includes(String(property))) return Reflect.apply(value, obj, args); // Pure immutable URI mapping, safe during a final stale render.
      return lease.run(() => Promise.resolve(Reflect.apply(value, obj, args)));
    };
  } });
}
type ActiveDataset = { dataset: Dataset; lease: DatasetLease; raw: SQLite.SQLiteDatabase; deps: ReturnType<typeof scopedDeps> };
interface RuntimeState { active: ActiveDataset | null; synthetic?: SyntheticAccountBackend; session?: AccountSession; registry?: Promise<DatasetRegistry> }
// Development Fast Refresh must not abandon an old connection or start a second refresh flight.
const holder = globalThis as typeof globalThis & { __qingshiAccountRuntime?: RuntimeState };
const state = holder.__qingshiAccountRuntime ??= { active: null };
const hash = async (value: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
// Web 预览使用内存数据库，刷新即重置模拟数据和健康记录；原生仍使用持久数据库。
// 注意：expo-sqlite 在 Web 初始化时仍会占用 OPFS，同一浏览器同一端口只应保留一个预览标签页。
const webPreview = isWebAccountPreview();
const previewValues = new Map<string, string>();
// 同一预览页面内按数据集复用内存连接，退出再登录时保留本机记录；刷新页面后整体重置。
const previewDatabases = new Map<string, SQLite.SQLiteDatabase>();
const accountStorage: SecretStorage = webPreview ? {
  async getItemAsync(key) { return previewValues.get(key) ?? null; },
  async setItemAsync(key, value) { previewValues.set(key, value); },
  async deleteItemAsync(key) { previewValues.delete(key); },
} : expoSecureStorage;
const hostedUrl = accountApiUrl();
if (!hostedUrl && !webPreview && !isAccountDevelopmentEnabled()) throw new Error('账号服务 HTTPS 配置无效');
export const accountSession = state.session ??= new AccountSession(
  hostedUrl ? createAccountHttp(hostedUrl) : (state.synthetic ??= new SyntheticAccountBackend(accountStorage, () => Crypto.randomUUID(), hash)),
  accountStorage,
  Date.now,
  hostedUrl ? async () => (await Network.getNetworkStateAsync()).isConnected === false : undefined,
);
export function initializeAccountRegistry(): Promise<DatasetRegistry> {
  return state.registry ??= (async () => {
    const raw = await SQLite.openDatabaseAsync(webPreview ? ':memory:' : 'account_registry.sqlite', { useNewConnection: true });
    const registry = new DatasetRegistry(createSerializedDatabase(wrap(raw)), () => Crypto.randomUUID());
    try { await registry.init(); }
    catch (error) { await raw.closeAsync(); throw error; }
    return registry;
  })().catch(error => { state.registry = undefined; throw error; });
}
function scopedDeps(dataset: Dataset, lease: DatasetLease, serialized: SqlDatabase) {
  const storage: SecretStorage = {
    getItemAsync: key => expoSecureStorage.getItemAsync(`dataset.${dataset.dataset_id}.${key}`),
    setItemAsync: (key, value) => expoSecureStorage.setItemAsync(`dataset.${dataset.dataset_id}.${key}`, value),
    deleteItemAsync: key => expoSecureStorage.deleteItemAsync(`dataset.${dataset.dataset_id}.${key}`),
  };
  const db = guarded(serialized, lease);
  const files = guarded(createExpoFileOps(dataset.root), lease, ['toUri']);
  const ownerCurrent = () => accountSession.state.user?.id === dataset.owner_user_id
    && state.active?.dataset.dataset_id === dataset.dataset_id;
  const photoCloud = hostedUrl ? new MealPhotoCloud({
    db, files, now: Date.now, ownerCurrent,
    requiredHealthPrivacyVersion: HEALTH_SYNC_CONSENT_VERSION,
    online: async () => { const info = await Network.getNetworkStateAsync(); return info.isConnected !== false && info.isInternetReachable !== false; },
    authorized: (path, body) => accountSession.authorized(path, body, 'POST', undefined, dataset.owner_user_id),
  }) : undefined;
  const sync = hostedUrl ? new CloudSyncController({
    db, ownerUserId: dataset.owner_user_id, datasetId: dataset.dataset_id, newId: () => Crypto.randomUUID(),
    ownerCurrent,
    deferAutomaticStart: true,
    accountScopedConsent: true,
    diagnosticSink: nativeSyncDiagnosticSink(),
    diagnosticOnStart: process.env.EXPO_PUBLIC_SYNC_DIAGNOSTICS_ON_START === 'true',
    afterSync: () => photoCloud?.start(),
    authorized: (path, body, method, observeHttp) => accountSession.authorized(path, body, method, observeHttp, dataset.owner_user_id),
    cleanup: (mode: ClearSyncMode) => clearAllData({ db, files, now: Date.now }, { syncMode: mode }),
  }) : undefined;
  return { uninstrumentedDb: db, ownerUserId: dataset.owner_user_id, canCreateHealthProfile: () => accountSession.state.user?.id === dataset.owner_user_id,
    db: sync ? instrumentCloudSyncWrites(db, () => sync.notifyLocalChange()) : db, files, photoCloud,
    keys: guarded(createApiKeyStore(storage, () => Crypto.randomUUID()), lease), sync };
}
export async function closeAccountDataset() {
  clearPreparedImageCache();
  const old = state.active;
  state.active = null;
  if (old) {
    await Promise.all([old.deps.sync?.close(), old.deps.photoCloud?.close()]);
    await old.lease.close();
    // Web 预览保留内存连接，退出或切换账号后再次登录仍能看到该账号的本机记录。
    if (!webPreview) await old.raw.closeAsync();
  }
}
export async function purgeDeletedAccountDatasets(): Promise<boolean> {
  const registry = await initializeAccountRegistry();
  let complete = true;
  for (const dataset of await registry.pendingDeletions()) {
    try {
      if (state.active?.dataset.dataset_id === dataset.dataset_id) throw new Error('请先关闭当前数据集');
      if (webPreview) {
        const raw = previewDatabases.get(dataset.dataset_id);
        await raw?.closeAsync();
        previewDatabases.delete(dataset.dataset_id);
      } else {
        if (!/^[A-Za-z0-9-]{8,64}$/.test(dataset.dataset_id)
          || dataset.root !== `datasets/${dataset.dataset_id}` || !/^[A-Za-z0-9_-]+\.sqlite$/.test(dataset.db_name)) {
          throw new Error('数据集路径无效');
        }
        const root = new Directory(Paths.document, dataset.root);
        if (root.exists) root.delete();
        await SQLite.deleteDatabaseAsync(dataset.db_name);
        for (const key of [API_KEY_STORAGE_KEY, API_KEY_VERIFIED_STORAGE_KEY, API_KEY_INSTANCE_STORAGE_KEY]) {
          await expoSecureStorage.deleteItemAsync(`dataset.${dataset.dataset_id}.${key}`);
        }
      }
      await registry.finishDeletion(dataset.owner_user_id);
    } catch { complete = false; }
  }
  return complete;
}

export async function activateAccountDataset(dataset: Dataset) {
  if (state.active) throw new Error('请先关闭当前数据集');
  const cached = webPreview ? previewDatabases.get(dataset.dataset_id) : undefined;
  const raw = cached ?? await SQLite.openDatabaseAsync(webPreview ? ':memory:' : dataset.db_name, { useNewConnection: true });
  if (webPreview && !cached) previewDatabases.set(dataset.dataset_id, raw);
  const serialized = createSerializedDatabase(wrap(raw));
  try {
    await migrate(serialized);
    if (accountApiUrl()) await initializeSyncState(serialized, {
      ownerUserId: dataset.owner_user_id, datasetId: dataset.dataset_id, deviceId: Crypto.randomUUID(),
    }, Date.now());
  }
  catch (error) {
    if (webPreview) previewDatabases.delete(dataset.dataset_id);
    await raw.closeAsync();
    throw error;
  }
  const lease = new DatasetLease();
  state.active = { dataset, raw, lease, deps: scopedDeps(dataset, lease, serialized) };
}
export function currentAccountDatasetDeps() {
  if (!state.active) throw new Error('账号数据集尚未打开');
  return state.active.deps;
}
