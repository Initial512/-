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
   * 而本事务在等它。事务活跃期间根句柄归事务边界所有，任何根句柄重入都会被拒绝；
   * 独立业务流必须使用 `createDatabaseScope(db)` 派生自己的句柄，按统一队列顺序等待。
   */
  transaction(task: (txn: SqlExecutor) => Promise<void>): Promise<void>;
  /**
   * 只读事务（BEGIN DEFERRED）：用于首页/档案这类纯查询的一致性快照。
   * 不拿写锁，也不会让写路径排在读路径后面等锁。**task 内不得写库**——
   * DEFERRED 事务里的写会触发锁升级，失去它存在的意义。
   */
  readTransaction(task: (txn: SqlExecutor) => Promise<void>): Promise<void>;
}

const scopeFactories = new WeakMap<SqlDatabase, () => SqlDatabase>();
/** 为包装后的 SqlDatabase 注册作用域派生函数（保持 SqlDatabase 全方法均为异步的接口契约）。 */
export function registerDatabaseScope(db: SqlDatabase, factory: () => SqlDatabase): SqlDatabase {
  scopeFactories.set(db, factory);
  return db;
}

/**
 * 派生共享同一单连接串行队列、但拥有独立所有权的调用句柄（兼容 React Native / Hermes）。
 * 事务活跃期间根句柄及本事务所属派生句柄拒绝重入；其他派生句柄的独立操作仍按提交顺序排队。
 * 事务 callback、异步 helper 与定时器回调必须显式传递 tx；过期 tx 一律拒绝。
 */
export function createDatabaseScope(db: SqlDatabase): SqlDatabase {
  const factory = scopeFactories.get(db);
  return factory ? factory() : db;
}

/**
 * 在单一连接上把所有操作串行化，写事务用 BEGIN IMMEDIATE、只读事务用 BEGIN DEFERRED。
 * 目的：避免 UI 写入与后台任务写入交错进入同一事务或触发 "database is locked"。
 */
export function createSerializedDatabase(raw: SqlExecutor): SqlDatabase {
  let chain: Promise<unknown> = Promise.resolve();
  let transactionActive = false;
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.then(fn);
    chain = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  };

  const nestedError = () => new Error('nested db access inside transaction');
  const runTransactionBody = async (
    begin: string,
    task: (txn: SqlExecutor) => Promise<void>,
    setScopeActive: ((active: boolean) => void) | undefined,
  ): Promise<void> => {
    setScopeActive?.(true);
    transactionActive = true;
    let began = false;
    let active = true;
    const started = new Set<Promise<unknown>>();
    // 并发 tx 调用按发起顺序进入驱动；失败后排队语句不得越过失败点，
    // 否则 INSERT OR ROLLBACK 自动结束事务后，后续写入会在 autocommit 中落库。
    let statementChain: Promise<void> = Promise.resolve();
    let statementFailed = false;
    let statementError: unknown;
    // Promise.all 提前拒绝时，其他已交给驱动的 SQL 仍可能在途；提交或回滚前必须全部收尾。
    const drainStarted = async (): Promise<void> => { await Promise.allSettled([...started]); };
    try {
      await raw.execAsync(begin);
      began = true;

      const wrapRaw = <T>(op: () => Promise<T>): Promise<T> => {
        if (!active) {
          return Promise.reject(new Error('transaction is no longer active'));
        }
        const operation = statementChain.then<T>(() => {
          if (statementFailed) throw statementError;
          return op();
        });
        statementChain = operation.then(
          () => undefined,
          error => {
            if (!statementFailed) {
              statementFailed = true;
              statementError = error;
            }
          },
        );
        started.add(operation);
        void operation.finally(() => started.delete(operation)).catch(() => undefined);
        return operation;
      };

      const tx: SqlExecutor = {
        execAsync: (sql) => wrapRaw(() => raw.execAsync(sql)),
        runAsync: (sql, params) => wrapRaw(() => raw.runAsync(sql, params)),
        getFirstAsync: <T>(sql: string, params?: SqlValue[]) => wrapRaw(() => raw.getFirstAsync<T>(sql, params)),
        getAllAsync: <T>(sql: string, params?: SqlValue[]) => wrapRaw(() => raw.getAllAsync<T>(sql, params)),
      };

      await task(tx);
      active = false;
      await drainStarted();
      if (statementFailed) throw statementError;
      await raw.execAsync('COMMIT');
    } catch (e) {
      active = false;
      await drainStarted();
      if (began) {
        try {
          await raw.execAsync('ROLLBACK');
        } catch {
          // 回滚失败时保留原始错误
        }
      }
      throw e;
    } finally {
      active = false;
      setScopeActive?.(false);
      transactionActive = false;
    }
  };

  let rootHandle!: SqlDatabase;
  let rootOriginals!: SqlDatabase;

  const makeHandle = (exclusiveOnTxn: boolean): SqlDatabase => {
    let scopeInTxn = false;
    const isBlocked = () => exclusiveOnTxn ? scopeInTxn : transactionActive;
    const setScopeActive = (active: boolean) => {
      scopeInTxn = active;
    };
    const runGuarded = <T>(fn: () => Promise<T>): Promise<T> => {
      if (isBlocked()) return Promise.reject(nestedError());
      return serial(fn);
    };
    const runScopedTxn = (begin: string, method: 'transaction' | 'readTransaction') => (task: (txn: SqlExecutor) => Promise<void>) => {
      if (isBlocked()) return Promise.reject(nestedError());
      const setActive = (active: boolean) => setScopeActive(active);
      if (exclusiveOnTxn && rootHandle[method] !== rootOriginals[method]) {
        return rootHandle[method](async (tx) => {
          setActive(true);
          try { await task(tx); }
          finally { setActive(false); }
        });
      }
      const run = () => runTransactionBody(begin, task, exclusiveOnTxn ? setActive : undefined);
      return exclusiveOnTxn ? serial(run) : runGuarded(run);
    };

    const handle: SqlDatabase = {
      execAsync: (sql) => (
        isBlocked() ? Promise.reject(nestedError())
          : exclusiveOnTxn && rootHandle.execAsync !== rootOriginals.execAsync ? rootHandle.execAsync(sql)
            : runGuarded(() => raw.execAsync(sql))
      ),
      runAsync: (sql, params) => (
        isBlocked() ? Promise.reject(nestedError())
          : exclusiveOnTxn && rootHandle.runAsync !== rootOriginals.runAsync ? rootHandle.runAsync(sql, params)
            : runGuarded(() => raw.runAsync(sql, params))
      ),
      getFirstAsync: <T>(sql: string, params?: SqlValue[]) => (
        isBlocked() ? Promise.reject(nestedError())
          : exclusiveOnTxn && rootHandle.getFirstAsync !== rootOriginals.getFirstAsync ? rootHandle.getFirstAsync<T>(sql, params)
            : runGuarded(() => raw.getFirstAsync<T>(sql, params))
      ),
      getAllAsync: <T>(sql: string, params?: SqlValue[]) => (
        isBlocked() ? Promise.reject(nestedError())
          : exclusiveOnTxn && rootHandle.getAllAsync !== rootOriginals.getAllAsync ? rootHandle.getAllAsync<T>(sql, params)
            : runGuarded(() => raw.getAllAsync<T>(sql, params))
      ),
      transaction: runScopedTxn('BEGIN IMMEDIATE', 'transaction'),
      readTransaction: runScopedTxn('BEGIN DEFERRED', 'readTransaction'),
    };
    return registerDatabaseScope(handle, () => (exclusiveOnTxn ? handle : makeHandle(true)));
  };

  rootHandle = makeHandle(false);
  rootOriginals = { ...rootHandle };
  return rootHandle;
}
