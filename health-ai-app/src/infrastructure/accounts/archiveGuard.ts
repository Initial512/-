import * as SQLite from 'expo-sqlite';
import { sqliteDirectoryUri } from './sqlitePaths.ts';
import { File } from 'expo-file-system';
/** Standalone builds must keep previously claimed history private. */
export async function assertLegacyDatabaseUnclaimed() {
  const dir: unknown = SQLite.defaultDatabaseDirectory;
  if (typeof dir !== 'string' || !new File(sqliteDirectoryUri(dir), 'account_registry.sqlite').exists) return;
  const registry = await SQLite.openDatabaseAsync('account_registry.sqlite', { useNewConnection: true });
  try {
    const previous = await registry.getFirstAsync("SELECT 1 FROM sqlite_master WHERE type='table' AND name='datasets'");
    if (!previous) return;
    const row = await registry.getFirstAsync<{ owner_user_id: string | null }>("SELECT owner_user_id FROM datasets WHERE dataset_id='legacy'");
    if (row?.owner_user_id) throw new Error('本机历史已关联账号，无法从独立模式读取。');
  } finally { await registry.closeAsync(); }
}
