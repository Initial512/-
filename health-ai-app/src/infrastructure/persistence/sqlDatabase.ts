/**
 * 与具体 SQLite 驱动无关的最小接口。
 * App 内由 expo-sqlite 实现；单测中由 Node 内置 node:sqlite 实现，执行同一套 SQL。
 */
export type SqlValue = string | number | null;

export interface SqlRunResult {
  changes: number;
}

export interface SqlExecutor {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: SqlValue[]): Promise<SqlRunResult>;
  getFirstAsync<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
}

export interface SqlDatabase extends SqlExecutor {
  /** 串行化的写事务；task 内只能使用传入的 txn 执行 SQL */
  transaction(task: (txn: SqlExecutor) => Promise<void>): Promise<void>;
}

/**
 * 在单一连接上把所有操作串行化，并用 BEGIN IMMEDIATE 实现事务。
 * 目的：避免 UI 写入与后台任务写入交错进入同一事务或触发 "database is locked"。
 */
export function createSerializedDatabase(raw: SqlExecutor): SqlDatabase {
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.then(fn);
    chain = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  };

  return {
    execAsync: (sql) => serial(() => raw.execAsync(sql)),
    runAsync: (sql, params) => serial(() => raw.runAsync(sql, params)),
    getFirstAsync: <T>(sql: string, params?: SqlValue[]) => serial(() => raw.getFirstAsync<T>(sql, params)),
    getAllAsync: <T>(sql: string, params?: SqlValue[]) => serial(() => raw.getAllAsync<T>(sql, params)),
    transaction: (task) =>
      serial(async () => {
        await raw.execAsync('BEGIN IMMEDIATE');
        try {
          await task(raw);
          await raw.execAsync('COMMIT');
        } catch (e) {
          try {
            await raw.execAsync('ROLLBACK');
          } catch {
            // 回滚失败时保留原始错误
          }
          throw e;
        }
      }),
  };
}
