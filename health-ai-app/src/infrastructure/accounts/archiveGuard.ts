import * as SQLite from 'expo-sqlite';
import { sqliteDirectoryUri } from './sqlitePaths.ts';
import { File } from 'expo-file-system';
/** Disabling the development feature must not expose a claimed legacy database as guest data. */
export async function assertLegacyDatabaseUnclaimed() {
  const dir: unknown = SQLite.defaultDatabaseDirectory;
  if (typeof dir !== 'string' || !new File(sqliteDirectoryUri(dir), 'account_registry.sqlite').exists) return;
  const registry = await SQLite.openDatabaseAsync('account_registry.sqlite', { useNewConnection: true });
  try {
    const row = await registry.getFirstAsync<{ owner_user_id: string | null }>("SELECT owner_user_id FROM datasets WHERE dataset_id='legacy'");
    if (row?.owner_user_id) throw new Error('本机历史已关联账号，请使用支持账号的开发版本读取；记录未删除');
  } finally { await registry.closeAsync(); }
}
