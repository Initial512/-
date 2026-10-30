import * as SQLite from 'expo-sqlite';

import { shareInitialization } from '../../app/localRecovery.ts';
import { migrate } from './migrations.ts';
import { createSerializedDatabase, type SqlDatabase, type SqlExecutor } from './sqlDatabase.ts';

export const HEALTH_DB_NAME = 'health_data.sqlite';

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

const openSharedHealthDatabase = shareInitialization(async (): Promise<SqlDatabase> => {
  const raw = await SQLite.openDatabaseAsync(HEALTH_DB_NAME);
  const db = createSerializedDatabase(wrap(raw));
  try { await migrate(db); } catch (error) {
    await raw.closeAsync().catch(() => undefined);
    throw error;
  }
  return db;
});

/** Expo may reuse a native connection; use one serialization queue across UI remounts. */
export function openHealthDatabase(): Promise<SqlDatabase> {
  return openSharedHealthDatabase();
}
