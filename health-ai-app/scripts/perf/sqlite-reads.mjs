import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runSqliteReadBenchmark } from './sqlite-read-workload.ts';

const dir = mkdtempSync(join(tmpdir(), 'qingshi-c2-'));
try {
  const sqlite = new DatabaseSync(':memory:');
  process.stdout.write(`Node ${process.version}, SQLite ${sqlite.prepare('SELECT sqlite_version() AS v').get().v}\n`);
  sqlite.close();
  for (const row of await runSqliteReadBenchmark(async (name) => {
    const connection = new DatabaseSync(join(dir, name));
    return {
      sql: {
        execAsync: async (sql) => connection.exec(sql),
        runAsync: async (sql, params = []) => ({ changes: Number(connection.prepare(sql).run(...params).changes) }),
        getFirstAsync: async (sql, params = []) => connection.prepare(sql).get(...params) ?? null,
        getAllAsync: async (sql, params = []) => connection.prepare(sql).all(...params),
      },
      close: async () => connection.close(),
    };
  })) {
    assert.equal(row.errors, 0);
    process.stdout.write(`${JSON.stringify(row)}\n`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
