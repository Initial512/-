import { assertLegacyDatabaseUnclaimed } from '../accounts/archiveGuard.ts';
import * as SQLite from 'expo-sqlite';

import { shareInitialization } from './initialization.ts';
import { migrate } from './migrations.ts';
import { createDatabaseRoot, type DatabaseScopeSource, type SqlExecutor } from './sqlDatabase.ts';

const HEALTH_DB_NAME = 'health_data.sqlite';

function wrap(db: SQLite.SQLiteDatabase): SqlExecutor {
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: async (sql, params = []) => {
      const r = await db.runAsync(sql, params);
      return { changes: r.changes };
    },
    getFirstAsync: <T>(sql: string, params: (string | number | null)[] = []) => db.getFirstAsync<T>(sql, params),
    getAllAsync: <T>(sql: string, params: (string | number | null)[] = []) => db.getAllAsync<T>(sql, params),
  };
}

const openSharedHealthDatabase = shareInitialization(async (): Promise<DatabaseScopeSource> => {
  const webPreview = __DEV__ && process.env.EXPO_OS === "web";

  if (!webPreview) await assertLegacyDatabaseUnclaimed();
  const raw = await SQLite.openDatabaseAsync(webPreview ? "health_web_preview.sqlite" : HEALTH_DB_NAME);
  const db = createDatabaseRoot(wrap(raw));
  try {
    await migrate(db);
  } catch (error) {
    await raw.closeAsync().catch(() => undefined);
    throw error;
  }
  return db;
});

/** Expo may reuse a native connection; use one serialization queue across UI remounts. */
export function openHealthDatabase(): Promise<DatabaseScopeSource> {
  return openSharedHealthDatabase();
}
