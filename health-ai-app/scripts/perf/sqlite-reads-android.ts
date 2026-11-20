import { registerRootComponent } from 'expo';
import * as SQLite from 'expo-sqlite';
import { createElement, useEffect, useState } from 'react';
import { Text } from 'react-native';
import type { SqlValue } from '../../src/infrastructure/persistence/sqlDatabase.ts';
import { runSqliteReadBenchmark } from './sqlite-read-workload.ts';

function Benchmark() {
  const [status, setStatus] = useState('SQLite C2 running');
  useEffect(() => {
    async function run() {
      const names = new Set<string>();
      const prefix = `c2-benchmark-${Date.now()}-`;
      try {
        const rows = await runSqliteReadBenchmark(async (name) => {
          const filename = prefix + name;
          names.add(filename);
          const db = await SQLite.openDatabaseAsync(filename, { useNewConnection: true });
          return {
            sql: {
              execAsync: (statement) => db.execAsync(statement),
              runAsync: (statement, params = []) => db.runAsync(statement, params),
              getFirstAsync: <T,>(statement: string, params: SqlValue[] = []) => db.getFirstAsync<T>(statement, params),
              getAllAsync: <T,>(statement: string, params: SqlValue[] = []) => db.getAllAsync<T>(statement, params),
            },
            close: () => db.closeAsync(),
          };
        });
        // eslint-disable-next-line no-console -- synthetic benchmark results only
        for (const row of rows) console.info('SQLITE_C2_RESULT', JSON.stringify(row));
        setStatus(rows.some(row => row.errors) ? 'SQLite C2 validation failed' : 'SQLite C2 complete');
      } finally {
        for (const filename of names) await SQLite.deleteDatabaseAsync(filename);
      }
    }
    void run().catch((error: unknown) => {
      // eslint-disable-next-line no-console -- isolated benchmark database only
      console.info('SQLITE_C2_FAILURE', String(error));
      setStatus(String(error));
    });
  }, []);
  return createElement(Text, { style: { padding: 32 } }, status);
}

registerRootComponent(Benchmark);
