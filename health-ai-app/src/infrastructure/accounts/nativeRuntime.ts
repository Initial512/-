import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { AccountSession } from '../../application/accounts/session.ts';
import { SyntheticAccountBackend } from '../../application/accounts/mock.ts';
import { createAccountHttp } from '../../application/accounts/api.ts';
import { DatasetLease, DatasetRegistry, type Dataset, type BackupManifest } from '../../application/accounts/datasets.ts';
import { expoSecureStorage } from '../secrets/expoSecureStorage.ts';
import { createApiKeyStore, type SecretStorage } from '../secrets/apiKeyStore.ts';
import { createExpoFileOps } from '../photos/expoFileOps.ts';
import { createSerializedDatabase, type SqlExecutor } from '../persistence/sqlDatabase.ts';
import { migrate } from '../persistence/migrations.ts';
import { accountApiUrl, isAccountDevelopmentEnabled } from '../../config/accountFlags.ts';
import { sqliteDirectoryUri } from './sqlitePaths.ts';
import { hashReader } from '../../application/accounts/streamHash.ts';
import { requireBackupSpace, validateBackupManifest, validPhotoPath } from '../../application/accounts/backupSafety.ts';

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
export const syntheticAccounts = state.synthetic ??= new SyntheticAccountBackend(expoSecureStorage, () => Crypto.randomUUID(), hash);
export const accountSession = state.session ??= new AccountSession(accountApiUrl() ? createAccountHttp(accountApiUrl()) : syntheticAccounts, expoSecureStorage);
export function initializeAccountRegistry(): Promise<DatasetRegistry> {
  return state.registry ??= (async () => {
    const raw = await SQLite.openDatabaseAsync('account_registry.sqlite', { useNewConnection: true });
    const registry = new DatasetRegistry(createSerializedDatabase(wrap(raw)), () => Crypto.randomUUID());
    await registry.init();
    return registry;
  })().catch(error => { state.registry = undefined; throw error; });
}
function scopedDeps(dataset: Dataset, raw: SQLite.SQLiteDatabase, lease: DatasetLease) {
  const storage: SecretStorage = (dataset.legacy || dataset.key_scope === 'legacy') ? expoSecureStorage : {
    getItemAsync: key => expoSecureStorage.getItemAsync(`dataset.${dataset.dataset_id}.${key}`),
    setItemAsync: (key, value) => expoSecureStorage.setItemAsync(`dataset.${dataset.dataset_id}.${key}`, value),
    deleteItemAsync: key => expoSecureStorage.deleteItemAsync(`dataset.${dataset.dataset_id}.${key}`),
  };
  return { ownerUserId: dataset.owner_user_id, canCreateHealthProfile: () => !!dataset.owner_user_id && accountSession.state.user?.id === dataset.owner_user_id, db: guarded(createSerializedDatabase(wrap(raw)), lease), files: guarded(createExpoFileOps(dataset.root), lease, ['toUri']), keys: guarded(createApiKeyStore(storage, () => Crypto.randomUUID()), lease) };
}
export async function closeAccountDataset() {
  const old = state.active;
  state.active = null;
  if (old) { await old.lease.close(); await old.raw.closeAsync(); }
}
export async function activateAccountDataset(dataset: Dataset) {
  if (state.active) throw new Error('请先关闭旧数据集');
  const raw = await SQLite.openDatabaseAsync(dataset.db_name, { useNewConnection: true });
  try { await migrate(createSerializedDatabase(wrap(raw))); }
  catch (error) { await raw.closeAsync(); throw error; }
  const lease = new DatasetLease();
  state.active = { dataset, raw, lease, deps: scopedDeps(dataset, raw, lease) };
}
export function currentAccountDatasetDeps() {
  if (!state.active) throw new Error('账号数据集尚未选择');
  return state.active.deps;
}

/** Empty installs can start an account dataset directly. Any unreadable legacy data needs review. */
export async function hasLegacyRecords(): Promise<boolean> {
  try {
    const file = new File(sqliteDirectoryUri(SQLite.defaultDatabaseDirectory), 'health_data.sqlite');
    if (file.exists) {
      const raw = await SQLite.openDatabaseAsync('health_data.sqlite', { useNewConnection: true });
      try {
        const tables = await raw.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'");
        const userTables = ['meals', 'meal_photos', 'health_profiles', 'nutrition_plans', 'food_items', 'ai_jobs', 'meal_food_corrections', 'recipe_ai_requests'];
        const present = new Set(tables.map(table => table.name));
        for (const table of userTables) {
          if (present.has(table) && await raw.getFirstAsync(`SELECT 1 FROM ${table} LIMIT 1`)) return true;
        }
      } finally { await raw.closeAsync(); }
    }
    return (await createExpoFileOps().listAllPhotos()).length > 0;
  } catch { return true; }
}
export async function hashBackupFile(file: File) {
  const bytes = file.size;
  if (!file.exists || !Number.isSafeInteger(bytes) || bytes < 0) throw new Error('文件不可读');
  const sha = await hashReader(file.open(), bytes);
  if (file.size !== bytes) throw new Error('文件大小已变化');
  return sha;
}
export async function backupLegacyDataset(test?: { backupId?: string; availableBytes?: () => number; afterCopy?: (target: File) => Promise<void> }): Promise<BackupManifest> {
  if (test && !isAccountDevelopmentEnabled()) throw new Error('故障注入只允许开发验收');
  const available = test?.availableBytes ?? (() => Paths.availableDiskSpace);
  if (state.active) throw new Error('历史备份前必须关闭数据集');
  const source = await SQLite.openDatabaseAsync('health_data.sqlite', { useNewConnection: true });
  let dest: SQLite.SQLiteDatabase | null = null; let dir: Directory | null = null; let created = false;
  try {
    const pages = (await source.getFirstAsync<{ page_count: number }>('PRAGMA page_count'))!.page_count;
    const pageSize = (await source.getFirstAsync<{ page_size: number }>('PRAGMA page_size'))!.page_size;
    const files = createExpoFileOps(); const paths = await files.listAllPhotos();
    const sizes = await Promise.all(paths.map(path => files.size(path)));
    const photoBytes = sizes.reduce((a,b) => a+b,0);
    requireBackupSpace(available(),pages*pageSize,photoBytes);
    const backup_id = test?.backupId ?? Crypto.randomUUID();
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(backup_id)) throw new Error('备份标识无效');
    dir = new Directory(Paths.document,'account-backups',backup_id);
    // A fresh directory is mandatory: never overwrite any earlier backup.
    dir.create({ intermediates: true, idempotent: false }); created = true;
    const progress = new File(dir,'status.json'); progress.write(JSON.stringify({ stage: 'copying', backup_id }));
    dest = await SQLite.openDatabaseAsync('health.sqlite',{ useNewConnection: true },dir.uri);
    await SQLite.backupDatabaseAsync({ sourceDatabase: source,destDatabase: dest });
    if ((await dest.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check'))?.integrity_check !== 'ok') throw new Error('数据库备份完整性检查失败');
    const counts: Record<string,number> = {};
    const tables = await source.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    for (const { name } of tables) {
      const quoted = '"'+name.replace(/"/g,'""')+'"';
      const left = await source.getFirstAsync<{ n: number }>(`SELECT count(*) n FROM ${quoted}`);
      const right = await dest.getFirstAsync<{ n: number }>(`SELECT count(*) n FROM ${quoted}`);
      if (left?.n !== right?.n) throw new Error('数据库备份行数校验失败'); counts[name] = left!.n;
    }
    if (tables.some(t => t.name === 'meal_photos')) {
      const referenced = await source.getAllAsync<{ relative_path: string }>("SELECT relative_path FROM meal_photos WHERE status='local_saved'");
      for (const p of referenced) if (!(await files.exists(p.relative_path))) throw new Error('存在缺失照片，请先检查本机历史');
    }
    const photos: BackupManifest['photos'] = []; let remaining = photoBytes;
    for (const [index,path] of paths.entries()) {
      if (!validPhotoPath(path)) throw new Error('照片路径无效');
      requireBackupSpace(available(),0,remaining);
      const original = new File(files.toUri(path)); const bytes = sizes[index]!;
      const sha256 = await hashBackupFile(original); const target = new File(dir,path);
      const parent = new Directory(target.parentDirectory.uri);
      if (!parent.exists) parent.create({ intermediates: true,idempotent: true });
      if (target.exists) throw new Error('备份目标已存在'); await original.copy(target);
      await test?.afterCopy?.(target);
      if (await hashBackupFile(target) !== sha256 || target.size !== bytes || await hashBackupFile(original) !== sha256) throw new Error('照片备份校验失败');
      photos.push({ path,sha256,bytes }); remaining -= bytes;
    }
    await dest.closeAsync(); dest = null;
    const manifest = { backup_id,database_sha256: await hashBackupFile(new File(dir,'health.sqlite')),counts,photos };
    validateBackupManifest(manifest,backup_id); new File(dir,'manifest.json').write(JSON.stringify(manifest));
    progress.write(JSON.stringify({ stage: 'complete',backup_id })); return manifest;
  } catch (error) {
    if (created && dir?.exists) { try { new File(dir,'status.json').write(JSON.stringify({ stage: 'incomplete' })); } catch { /* No manifest also quarantines partial backups. */ } }
    throw error;
  } finally { try { if (dest) await dest.closeAsync(); } finally { await source.closeAsync(); } }
}

/** Internal recovery primitive; caller holds maintenance lock with all dataset users stopped. */
export async function restoreLegacyBackup(user: string, backupId: string): Promise<Dataset> {
  if (state.active) throw new Error('恢复前必须关闭数据集');
  if (accountSession.state.user?.id !== user) throw new Error('恢复账号不匹配');
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(backupId)) throw new Error('备份标识无效');
  const registry = await initializeAccountRegistry(); const source = new Directory(Paths.document,'account-backups',backupId);
  const manifestFile = new File(source,'manifest.json'); if (!manifestFile.exists) throw new Error('备份尚未完成，不能恢复');
  const status = new File(source,'status.json');
  if (status.exists && JSON.parse(await status.text()).stage !== 'complete') throw new Error('备份未完成');
  const m = validateBackupManifest(JSON.parse(await manifestFile.text()),backupId); const dbFile = new File(source,'health.sqlite');
  if (await hashBackupFile(dbFile) !== m.database_sha256) throw new Error('备份数据库校验失败');
  for (const p of m.photos) { const f = new File(source,p.path); if (f.size !== p.bytes || await hashBackupFile(f) !== p.sha256) throw new Error('备份照片校验失败'); }
  requireBackupSpace(Paths.availableDiskSpace,dbFile.size,m.photos.reduce((n,p) => n+p.bytes,0));
  return registry.restoreLegacy(user,backupId,async target => {
    const targetDb = new File(sqliteDirectoryUri(SQLite.defaultDatabaseDirectory),target.db_name);
    if (!targetDb.exists) await dbFile.copy(targetDb);
    if (await hashBackupFile(targetDb) !== m.database_sha256) throw new Error('恢复数据库校验失败，保留隔离副本');
    const root = new Directory(Paths.document,target.root); root.create({ intermediates: true,idempotent: true });
    for (const p of m.photos) {
      const f = new File(root,p.path); const parent = new Directory(f.parentDirectory.uri); parent.create({ intermediates: true,idempotent: true });
      if (!f.exists) await new File(source,p.path).copy(f);
      if (f.size !== p.bytes || await hashBackupFile(f) !== p.sha256) throw new Error('恢复照片校验失败，保留隔离副本');
    }
    const raw = await SQLite.openDatabaseAsync(target.db_name,{ useNewConnection: true });
    try {
      if ((await raw.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check'))?.integrity_check !== 'ok') throw new Error('恢复数据库损坏');
      for (const [name,n] of Object.entries(m.counts)) if ((await raw.getFirstAsync<{ n: number }>(`SELECT count(*) n FROM "${name}"`))?.n !== n) throw new Error('恢复行数不一致');
      const photos = await raw.getAllAsync<{ relative_path: string }>("SELECT relative_path FROM meal_photos WHERE status='local_saved'");
      for (const p of photos) if (!m.photos.some(f => f.path === p.relative_path)) throw new Error('恢复缺少照片');
    } finally { await raw.closeAsync(); }
  });
}
