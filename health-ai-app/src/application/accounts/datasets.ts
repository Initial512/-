import {
  createDatabaseScope, isDatabaseScopeSource, registerDatabaseScope,
  type DatabaseScopeSource, type SqlDatabase, type SqlDatabaseSource,
} from '../../infrastructure/persistence/sqlDatabase.ts';

export interface Dataset {
  dataset_id: string;
  owner_user_id: string;
  db_name: string;
  root: string;
}

export class DatasetRegistry {
  private readonly db: SqlDatabase;
  private readonly id: () => string;

  constructor(db: SqlDatabaseSource, id: () => string) {
    this.db = createDatabaseScope(db);
    this.id = id;
  }

  async init() {
    const current = await this.db.getFirstAsync("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_datasets'");
    await this.db.execAsync(`CREATE TABLE IF NOT EXISTS account_dataset_deletions (
      owner_user_id TEXT PRIMARY KEY NOT NULL
    )`);
    if (current) return;
    await this.db.transaction(async tx => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS account_datasets (
          dataset_id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL UNIQUE,
          db_name TEXT NOT NULL UNIQUE, root TEXT NOT NULL UNIQUE
        )
      `);
      const previous = await tx.getFirstAsync("SELECT 1 FROM sqlite_master WHERE type='table' AND name='datasets'");
      if (previous) {
        // Keep the paths of existing independent account datasets. The old shared database
        // has legacy=1, and guest datasets and legacy recovery copies have no owner here.
        await tx.runAsync(`
          INSERT INTO account_datasets (dataset_id, owner_user_id, db_name, root)
          SELECT dataset_id, owner_user_id, db_name, root FROM datasets
          WHERE legacy=0 AND owner_user_id IS NOT NULL
          ON CONFLICT(owner_user_id) DO NOTHING
        `);
      }
    });
  }

  async markDeletion(user: string): Promise<void> {
    await this.db.runAsync('INSERT OR IGNORE INTO account_dataset_deletions(owner_user_id) VALUES(?)', [user]);
  }

  pendingDeletions(): Promise<Dataset[]> {
    return this.db.getAllAsync(`SELECT d.* FROM account_datasets d JOIN account_dataset_deletions p
      ON d.owner_user_id=p.owner_user_id`);
  }

  async finishDeletion(user: string): Promise<void> {
    // Keep the marker so a stale credential cannot re-open a deleted account's data.
    await this.db.runAsync('DELETE FROM account_datasets WHERE owner_user_id=?', [user]);
  }

  async getOrCreate(user: string): Promise<Dataset> {
    if (await this.db.getFirstAsync('SELECT 1 FROM account_dataset_deletions WHERE owner_user_id=?', [user])) {
      throw new Error('此账号已注销');
    }
    const find = () => this.db.getFirstAsync<Dataset>('SELECT * FROM account_datasets WHERE owner_user_id=?', [user]);
    const existing = await find();
    if (existing) return existing;

    const id = this.id();
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) throw new Error('数据集标识无效');
    const dataset: Dataset = { dataset_id: id, owner_user_id: user, db_name: `dataset_${id}.sqlite`, root: `datasets/${id}` };
    const inserted = await this.db.runAsync(
      'INSERT INTO account_datasets VALUES(?,?,?,?) ON CONFLICT(owner_user_id) DO NOTHING',
      [id, user, dataset.db_name, dataset.root],
    );
    if (inserted.changes === 1) return dataset;
    const concurrent = await find();
    if (!concurrent) throw new Error('无法打开账号记录');
    return concurrent;
  }
}

/** Every old callback captures this lease; deactivation rejects new work, then drains. */
export class DatasetLease {
  private active = true;
  private work = new Set<Promise<unknown>>();
  async run<T>(task: () => Promise<T>): Promise<T> {
    if (!this.active) throw new Error('数据集已关闭');
    const p = task(); this.work.add(p);
    try { return await p; } finally { this.work.delete(p); }
  }
  assert() { if (!this.active) throw new Error('数据集已关闭'); }
  async close() { this.active = false; await Promise.allSettled([...this.work]); }
}

/** 为数据集租约包装数据库句柄或根作用域边界，同时把租约透传到派生出的独立业务作用域。 */
export function guardDatabaseWithLease(target: DatabaseScopeSource, lease: DatasetLease): DatabaseScopeSource;
export function guardDatabaseWithLease(target: SqlDatabase, lease: DatasetLease): SqlDatabase;
export function guardDatabaseWithLease(target: SqlDatabaseSource, lease: DatasetLease): SqlDatabaseSource;
export function guardDatabaseWithLease(target: SqlDatabaseSource, lease: DatasetLease): SqlDatabaseSource {
  if (isDatabaseScopeSource(target)) {
    return { openScope: () => guardDatabaseWithLease(target.openScope(), lease) };
  }
  const wrapped = new Proxy(target, {
    get(obj, property) {
      const value: unknown = Reflect.get(obj, property);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => lease.run(() => Promise.resolve(Reflect.apply(value, obj, args)));
    },
  });
  return registerDatabaseScope(wrapped, () => {
    const scoped = createDatabaseScope(target);
    return scoped === target ? wrapped : guardDatabaseWithLease(scoped, lease);
  });
}
