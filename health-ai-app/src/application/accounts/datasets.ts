import type { SqlDatabase } from '../../infrastructure/persistence/sqlDatabase.ts';
export interface Dataset { dataset_id: string; owner_user_id: string | null; db_name: string; root: string; legacy: number; key_scope?: 'legacy' }
export interface BackupManifest { backup_id: string; database_sha256: string; counts: Record<string, number>; photos: { path: string; sha256: string; bytes: number }[] }
export const REGISTRY_SCHEMA = `
CREATE TABLE IF NOT EXISTS datasets(dataset_id TEXT PRIMARY KEY,owner_user_id TEXT UNIQUE,db_name TEXT NOT NULL UNIQUE,root TEXT NOT NULL UNIQUE,legacy INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS dataset_claims(dataset_id TEXT PRIMARY KEY REFERENCES datasets(dataset_id),owner_user_id TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN ('backing_up','verified','committed')),manifest_json TEXT);
CREATE TABLE IF NOT EXISTS dataset_restores(owner_user_id TEXT NOT NULL,backup_id TEXT NOT NULL,target_dataset_id TEXT NOT NULL UNIQUE REFERENCES datasets(dataset_id),previous_dataset_id TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN ('preparing','verified','committed')),PRIMARY KEY(owner_user_id,backup_id));
CREATE TABLE IF NOT EXISTS dataset_active_restores(owner_user_id TEXT PRIMARY KEY,dataset_id TEXT NOT NULL UNIQUE REFERENCES datasets(dataset_id));
`;
/** No file moves, no copies into another account, no health cloud sync. */
export class DatasetRegistry {
  private db: SqlDatabase; private id: () => string;
  constructor(db: SqlDatabase, id: () => string) { this.db = db; this.id = id; }
  async init(legacyName = 'health_data.sqlite') {
    await this.db.execAsync(REGISTRY_SCHEMA);
    await this.db.runAsync("INSERT OR IGNORE INTO datasets VALUES('legacy',NULL,?,'',1)", [legacyName]);
  }
  async owned(user: string) {
    const restored = await this.db.getFirstAsync<Dataset>('SELECT d.dataset_id,a.owner_user_id,d.db_name,d.root,d.legacy FROM dataset_active_restores a JOIN datasets d USING(dataset_id) WHERE a.owner_user_id=?', [user]);
    return restored ? { ...restored, key_scope: 'legacy' as const } : this.db.getFirstAsync<Dataset>('SELECT * FROM datasets WHERE owner_user_id=?', [user]);
  }
  async canClaim(user: string) {
    const row = await this.db.getFirstAsync<{ owner: string | null; reserved: string | null }>(`SELECT d.owner_user_id AS owner,c.owner_user_id AS reserved FROM datasets d LEFT JOIN dataset_claims c USING(dataset_id) WHERE d.dataset_id='legacy'`);
    return !!row && (!row.owner || row.owner === user) && (!row.reserved || row.reserved === user);
  }
  async guest(): Promise<Dataset> {
    const legacy = await this.db.getFirstAsync<Dataset>("SELECT * FROM datasets WHERE dataset_id='legacy' AND owner_user_id IS NULL");
    if (legacy) return legacy;
    return (await this.db.getFirstAsync<Dataset>("SELECT * FROM datasets d WHERE legacy=0 AND owner_user_id IS NULL AND NOT EXISTS(SELECT 1 FROM dataset_restores r WHERE r.target_dataset_id=d.dataset_id)")) ?? this.create(null);
  }
  async create(user: string | null): Promise<Dataset> {
    const id = this.id();
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) throw new Error('数据集标识无效');
    const dataset: Dataset = { dataset_id: id, owner_user_id: user, db_name: `dataset_${id}.sqlite`, root: `datasets/${id}`, legacy: 0 };
    await this.db.runAsync('INSERT INTO datasets VALUES(?,?,?,?,0)', [id, user, dataset.db_name, dataset.root]);
    return dataset;
  }
  /** Isolated recovery: retain originals, activate only a fully validated new namespace. */
  async restoreLegacy(user: string, backupId: string, write: (target: Dataset) => Promise<void>): Promise<Dataset> {
    const original = await this.db.getFirstAsync<Dataset>("SELECT * FROM datasets WHERE dataset_id='legacy' AND owner_user_id=?", [user]);
    if (!original) throw new Error('只能恢复当前账号已关联的历史');
    const current = (await this.owned(user))!;
    let job = await this.db.getFirstAsync<{ target_dataset_id: string; previous_dataset_id: string; stage: string }>('SELECT * FROM dataset_restores WHERE owner_user_id=? AND backup_id=?', [user,backupId]);
    if (!job) {
      const id = this.id();
      if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) throw new Error('数据集标识无效');
      await this.db.transaction(async tx => {
        await tx.runAsync('INSERT INTO datasets VALUES(?,NULL,?,?,0)', [id,`dataset_${id}.sqlite`,`datasets/${id}`]);
        await tx.runAsync("INSERT INTO dataset_restores VALUES(?,?,?,?,'preparing')", [user,backupId,id,current.dataset_id]);
      });
      job = { target_dataset_id: id, previous_dataset_id: current.dataset_id, stage: 'preparing' };
    }
    const target = (await this.db.getFirstAsync<Dataset>('SELECT * FROM datasets WHERE dataset_id=?', [job.target_dataset_id]))!;
    if (job.stage === 'committed') {
      if (current.dataset_id !== target.dataset_id) throw new Error('已恢复到其他快照，请勿重放旧恢复');
      return { ...target, owner_user_id: user, key_scope: 'legacy' };
    }
    if (current.dataset_id !== job.previous_dataset_id) throw new Error('数据集状态已变化');
    await write(target);
    await this.db.runAsync("UPDATE dataset_restores SET stage='verified' WHERE owner_user_id=? AND backup_id=?", [user,backupId]);
    await this.db.transaction(async tx => {
      const active = await tx.getFirstAsync<{ dataset_id: string }>('SELECT dataset_id FROM dataset_active_restores WHERE owner_user_id=?', [user]);
      if ((active?.dataset_id ?? original.dataset_id) !== job!.previous_dataset_id) throw new Error('恢复期间归属已变化');
      await tx.runAsync('INSERT INTO dataset_active_restores VALUES(?,?) ON CONFLICT(owner_user_id) DO UPDATE SET dataset_id=excluded.dataset_id', [user,target.dataset_id]);
      await tx.runAsync("UPDATE dataset_restores SET stage='committed' WHERE owner_user_id=? AND backup_id=?", [user,backupId]);
    });
    return { ...target, owner_user_id: user, key_scope: 'legacy' };
  }
  async select(user: string, choice: 'legacy' | 'empty', backup: () => Promise<BackupManifest>): Promise<Dataset> {
    const owned = await this.owned(user);
    if (owned) return owned;
    if (choice === 'empty') {
      const pending = await this.db.getFirstAsync<{ stage: string }>("SELECT stage FROM dataset_claims WHERE owner_user_id=? AND stage!='committed'", [user]);
      if (pending) throw new Error('历史关联尚未完成，请先继续恢复；原记录和备份均保留');
      return this.create(user);
    }
    await this.db.transaction(async tx => {
      const d = await tx.getFirstAsync<Dataset>("SELECT * FROM datasets WHERE dataset_id='legacy'");
      const c = await tx.getFirstAsync<{ owner_user_id: string }>("SELECT * FROM dataset_claims WHERE dataset_id='legacy'");
      if (!d || d.owner_user_id || (c && c.owner_user_id !== user)) throw new Error('本机历史已关联或正由另一账号恢复');
      await tx.runAsync("INSERT INTO dataset_claims VALUES('legacy',?,'backing_up',NULL) ON CONFLICT(dataset_id) DO UPDATE SET stage='backing_up'", [user]);
    });
    // Retried after any crash: always make a fresh, fully checked backup; retain old attempts.
    const manifest = await backup();
    if (!manifest.database_sha256 || !manifest.backup_id) throw new Error('备份未完成校验');
    await this.db.runAsync("UPDATE dataset_claims SET stage='verified',manifest_json=? WHERE dataset_id='legacy' AND owner_user_id=?", [JSON.stringify(manifest), user]);
    await this.db.transaction(async tx => {
      const result = await tx.runAsync("UPDATE datasets SET owner_user_id=? WHERE dataset_id='legacy' AND owner_user_id IS NULL", [user]);
      if (result.changes !== 1) throw new Error('历史关联状态已变化');
      await tx.runAsync("UPDATE dataset_claims SET stage='committed' WHERE dataset_id='legacy' AND owner_user_id=?", [user]);
    });
    return (await this.owned(user))!;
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
