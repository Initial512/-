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
  /**
   * 串行化的写事务（BEGIN IMMEDIATE）；task 内只能使用传入的 txn 执行 SQL。
   * **在 task 内调用外层 db（包括再开 db.transaction / db.runAsync）会永久死锁**：它排在本事务之后，
   * 而本事务在等它。单连接串行队列无法在运行时区分这种误用与其他流程的正常排队，所以只能靠这条约定。
   */
  transaction(task: (txn: SqlExecutor) => Promise<void>): Promise<void>;
  /**
   * 只读事务（BEGIN DEFERRED）：用于首页/档案这类纯查询的一致性快照。
   * 不拿写锁，也不会让写路径排在读路径后面等锁。**task 内不得写库**——
   * DEFERRED 事务里的写会触发锁升级，失去它存在的意义。
   */
  readTransaction(task: (txn: SqlExecutor) => Promise<void>): Promise<void>;
}

/**
 * 在单一连接上把所有操作串行化，写事务用 BEGIN IMMEDIATE、只读事务用 BEGIN DEFERRED。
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

  const runTransaction = (begin: string) => (task: (txn: SqlExecutor) => Promise<void>) =>
    serial(async () => {
      await raw.execAsync(begin);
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
    });

  return {
    execAsync: (sql) => serial(() => raw.execAsync(sql)),
    runAsync: (sql, params) => serial(() => raw.runAsync(sql, params)),
    getFirstAsync: <T>(sql: string, params?: SqlValue[]) => serial(() => raw.getFirstAsync<T>(sql, params)),
    getAllAsync: <T>(sql: string, params?: SqlValue[]) => serial(() => raw.getAllAsync<T>(sql, params)),
    transaction: runTransaction('BEGIN IMMEDIATE'),
    readTransaction: runTransaction('BEGIN DEFERRED'),
  };
}
