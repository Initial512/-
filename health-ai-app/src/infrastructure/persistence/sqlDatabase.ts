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
   * 而本事务在等它。单连接串行队列无法在运行时区分共享根 db 上跨多跳异步的误用与其他流程的正常排队；
   * 单一业务流应使用 `createDatabaseScope(db)` 派生独立句柄以在整个异步事务周期内彻底拦截重入。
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
 * 仅允许派生独立业务作用域的根边界对象，不暴露任何直接 SQL 执行方法，
 * 防止事务回调或闭包跨异步边界绕过派生作用域直接操作原始根句柄。
 */
export interface DatabaseScopeSource {
  openScope(): SqlDatabase;
}

export type SqlDatabaseSource = SqlDatabase | DatabaseScopeSource;

export function isDatabaseScopeSource(source: SqlDatabaseSource | SqlExecutor): source is DatabaseScopeSource {
  return typeof (source as DatabaseScopeSource).openScope === 'function'
    && typeof (source as SqlExecutor).runAsync !== 'function';
}

const scopeFactories = new WeakMap<SqlDatabase, () => SqlDatabase>();

/** 为包装后的 SqlDatabase 注册作用域派生函数（保持 SqlDatabase 全方法均为异步的接口契约）。 */
export function registerDatabaseScope(db: SqlDatabase, factory: () => SqlDatabase): SqlDatabase {
  scopeFactories.set(db, factory);
  return db;
}

/**
 * 派生共享同一单连接串行队列、但拥有独立事务重入栅栏的调用句柄（兼容 React Native / Hermes）。
 * 同一作用域句柄在其事务整个异步生命周期内（含 Promise.all、异步 helper、定时器与闭包）
 * 均会立即拒绝任何外层重入，且不会阻塞根 db 或其他独立作用域句柄的正常排队。
 */
export function createDatabaseScope(source: SqlDatabaseSource): SqlDatabase {
  if (isDatabaseScopeSource(source)) return source.openScope();
  const factory = scopeFactories.get(source);
  return factory ? factory() : source;
}

/** 把根句柄收口为只允许派生业务作用域的边界对象，屏蔽直接 SQL 执行方法。 */
export function asDatabaseScopeSource(source: SqlDatabaseSource): DatabaseScopeSource {
  if (isDatabaseScopeSource(source)) return source;
  return { openScope: () => createDatabaseScope(source) };
}

/** 创建仅允许派生业务作用域的单连接串行根边界。 */
export function createDatabaseRoot(raw: SqlExecutor): DatabaseScopeSource {
  return asDatabaseScopeSource(createSerializedDatabase(raw));
}

export function withDatabaseScope<T>(source: SqlDatabaseSource, task: (db: SqlDatabase) => Promise<T>): Promise<T> {
  return task(createDatabaseScope(source));
}

/**
 * 在单一连接上把所有操作串行化，写事务用 BEGIN IMMEDIATE、只读事务用 BEGIN DEFERRED。
 * 目的：避免 UI 写入与后台任务写入交错进入同一事务或触发 "database is locked"。
 */
export function createSerializedDatabase(raw: SqlExecutor): SqlDatabase {
  let chain: Promise<unknown> = Promise.resolve();
  // 仅在同步进入 task(tx) 以及 `await tx.*` 恢复执行的同一微任务窗口内置位，
  // 依托 ECMAScript PromiseJobs FIFO 队列顺序，零误伤共享根 db 上的外部并发排队请求（兼容 Hermes）。
  let txnExecDepth = 0;

  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.then(fn);
    chain = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  };

  const runTransactionBody = async (
    begin: string,
    task: (txn: SqlExecutor) => Promise<void>,
    setScopeActive?: (active: boolean) => void,
  ): Promise<void> => {
    setScopeActive?.(true);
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
        return new Promise<T>((resolve, reject) => {
          operation.then(
            (value) => {
              // 按 FIFO 队列依次排入：[enter, 事务回调续体, exit]，不会波及更早或更晚排入的无关微任务。
              void Promise.resolve().then(() => { txnExecDepth += 1; });
              resolve(value);
              void Promise.resolve().then(() => { txnExecDepth -= 1; });
            },
            (error) => {
              void Promise.resolve().then(() => { txnExecDepth += 1; });
              reject(error);
              void Promise.resolve().then(() => { txnExecDepth -= 1; });
            },
          );
        });
      };

      const tx: SqlExecutor = {
        execAsync: (sql) => wrapRaw(() => raw.execAsync(sql)),
        runAsync: (sql, params) => wrapRaw(() => raw.runAsync(sql, params)),
        getFirstAsync: <T>(sql: string, params?: SqlValue[]) => wrapRaw(() => raw.getFirstAsync<T>(sql, params)),
        getAllAsync: <T>(sql: string, params?: SqlValue[]) => wrapRaw(() => raw.getAllAsync<T>(sql, params)),
      };

      let taskPromise: Promise<void>;
      txnExecDepth += 1;
      try {
        taskPromise = task(tx);
      } finally {
        txnExecDepth -= 1;
      }
      await taskPromise;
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
    }
  };

  let rootHandle!: SqlDatabase;
  let rootOriginals!: SqlDatabase;

  const makeHandle = (exclusiveOnTxn: boolean): SqlDatabase => {
    let scopeInTxn = false;
    const isBlocked = () => txnExecDepth > 0 || (exclusiveOnTxn && scopeInTxn);
    const runGuarded = <T>(fn: () => Promise<T>): Promise<T> => {
      if (isBlocked()) {
        return Promise.reject(new Error('nested db access inside transaction'));
      }
      return serial(fn);
    };
    const runScopedTxn = (begin: string, method: 'transaction' | 'readTransaction') => (task: (txn: SqlExecutor) => Promise<void>) => {
      if (isBlocked()) {
        return Promise.reject(new Error('nested db access inside transaction'));
      }
      if (exclusiveOnTxn && rootHandle[method] !== rootOriginals[method]) {
        return rootHandle[method](async (tx) => {
          scopeInTxn = true;
          try { await task(tx); }
          finally { scopeInTxn = false; }
        });
      }
      return serial(() => runTransactionBody(begin, task, exclusiveOnTxn ? (flag) => { scopeInTxn = flag; } : undefined));
    };

    const handle: SqlDatabase = {
      execAsync: (sql) => (
        isBlocked() ? Promise.reject(new Error('nested db access inside transaction'))
          : exclusiveOnTxn && rootHandle.execAsync !== rootOriginals.execAsync ? rootHandle.execAsync(sql)
            : runGuarded(() => raw.execAsync(sql))
      ),
      runAsync: (sql, params) => (
        isBlocked() ? Promise.reject(new Error('nested db access inside transaction'))
          : exclusiveOnTxn && rootHandle.runAsync !== rootOriginals.runAsync ? rootHandle.runAsync(sql, params)
            : runGuarded(() => raw.runAsync(sql, params))
      ),
      getFirstAsync: <T>(sql: string, params?: SqlValue[]) => (
        isBlocked() ? Promise.reject(new Error('nested db access inside transaction'))
          : exclusiveOnTxn && rootHandle.getFirstAsync !== rootOriginals.getFirstAsync ? rootHandle.getFirstAsync<T>(sql, params)
            : runGuarded(() => raw.getFirstAsync<T>(sql, params))
      ),
      getAllAsync: <T>(sql: string, params?: SqlValue[]) => (
        isBlocked() ? Promise.reject(new Error('nested db access inside transaction'))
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
