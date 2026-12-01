import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { deferredStartupMaintenance, recoverOnStartup } from '../src/application/keyAndMaintenance.ts';
import { clearAllData } from '../src/application/clearData.ts';
import { instrumentCloudSyncWrites } from '../src/application/cloudSync.ts';
import { syncMealStatusFromJobs } from '../src/infrastructure/persistence/mealStatusSync.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { findMealRecord } from '../src/infrastructure/persistence/mealRepository.ts';
import { createSerializedDatabase, type SqlDatabase, type SqlExecutor, type SqlValue } from '../src/infrastructure/persistence/sqlDatabase.ts';
import { applyPragmas, migrate, MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
import { listPhotoTree, type PhotoTreeReader } from '../src/infrastructure/photos/photoTree.ts';
import { findOrphanPhotos, type FileOps } from '../src/infrastructure/photos/photoStore.ts';
import { withLocalActivity, withPhotoScan } from '../src/infrastructure/maintenanceLock.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

const MARKER = 'startup_meal_status_repair_v1';
async function seeded() {
  const env = await makeEnv();
  const { mealId } = await submitPhoto(env.deps, { clientOpId: 'c6-fixture',
    sourceUri: await writeFakePhoto(env.srcDir, 'c6.jpg'), captureSource: 'camera', width: 10, height: 10 });
  const meal = (await findMealRecord(env.deps.db, mealId))!;
  return { ...env, mealId, jobId: meal.job_id };
}

function meter(db: SqlDatabase) {
  const statements: string[] = [];
  const instrument = <T extends object>(target: T): T => new Proxy(target, {
    get(obj, key) {
      const value: unknown = Reflect.get(obj, key);
      if (key === 'transaction' || key === 'readTransaction') return (work: (tx: object) => Promise<void>) =>
        Reflect.apply(value as (...args: unknown[]) => unknown, obj, [(tx: object) => work(instrument(tx))]);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => { statements.push(String(args[0])); return Reflect.apply(value, obj, args); };
    },
  });
  return { db: instrument(db), statements };
}

test('C6 同版本旧镜像只修一次；后续无在途任务时仅一条只读 SQL', async () => {
  const e = await seeded();
  try {
    await e.deps.db.runAsync("UPDATE meals SET status='processing' WHERE id=?", [e.mealId]);
    const m = meter(e.deps.db);
    await recoverOnStartup({ ...e.deps, db: m.db });
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'queued');
    assert.equal(m.statements.filter(s => s.startsWith('UPDATE meals SET status = CASE')).length, 1);
    assert.ok(await e.deps.db.getFirstAsync('SELECT value FROM app_settings WHERE key=?', [MARKER]));
    await e.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE id=?", [e.jobId]);
    await e.deps.db.runAsync("UPDATE meals SET status='failed_final' WHERE id=?", [e.mealId]);
    m.statements.length = 0;
    await recoverOnStartup({ ...e.deps, db: m.db });
    assert.equal(m.statements.length, 1);
    assert.ok(m.statements.every(s => /^SELECT/.test(s)));
    assert.equal((await e.deps.db.getFirstAsync<{ secure_delete: number }>('PRAGMA secure_delete'))?.secure_delete, 1);
  } finally { e.cleanup(); }
});

test('C6 有标记仍恢复崩溃任务；只同步受影响餐食，不重置请求尝试', async () => {
  const e = await seeded();
  try {
    await recoverOnStartup(e.deps);
    await e.deps.db.runAsync("UPDATE ai_jobs SET state='processing',locked_at=?,attempts=1 WHERE id=?", [e.clock.t - 1, e.jobId]);
    await e.deps.db.runAsync("UPDATE meals SET status='processing' WHERE id=?", [e.mealId]);
    await e.deps.db.runAsync("INSERT INTO job_request_attempts(job_id,started_at,outcome) VALUES(?,?,'reserved')", [e.jobId, e.clock.t]);
    const m = meter(e.deps.db);
    assert.equal(await recoverOnStartup({ ...e.deps, db: m.db }), 1);
    const sweep = m.statements.find(s => s.startsWith('UPDATE meals SET status = CASE'))!;
    assert.match(sweep, /AND id IN \(\?\)/);
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'queued');
    assert.equal((await e.deps.db.getFirstAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts WHERE job_id=?', [e.jobId]))?.outcome, 'delivery_uncertain');
    assert.equal((await e.deps.db.getFirstAsync<{ attempts: number }>('SELECT attempts FROM ai_jobs WHERE id=?', [e.jobId]))?.attempts, 1);
  } finally { e.cleanup(); }
});

test('C6 修复或标记写入失败一起回滚；下次启动重试', async () => {
  const e = await seeded();
  try {
    await e.deps.db.runAsync("UPDATE meals SET status='processing' WHERE id=?", [e.mealId]);
    const broken: SqlDatabase = { ...e.deps.db, transaction: work => e.deps.db.transaction(tx => work({ ...tx,
      runAsync: (s, p) => s.startsWith('INSERT INTO app_settings(key,value)') ? Promise.reject(new Error('synthetic write failure')) : tx.runAsync(s, p),
    })) };
    await assert.rejects(recoverOnStartup({ ...e.deps, db: broken }), /synthetic write failure/);
    assert.equal(await e.deps.db.getFirstAsync('SELECT value FROM app_settings WHERE key=?', [MARKER]), null);
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'processing');
    await recoverOnStartup(e.deps);
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'queued');
  } finally { e.cleanup(); }
});

test('C6 schema 变化后再次修复，旧标记不会跳过升级恢复', async () => {
  const e = await seeded();
  try {
    await recoverOnStartup(e.deps);
    await e.deps.db.runAsync("UPDATE meals SET status='processing' WHERE id=?", [e.mealId]);
    // 合成未来 schema 升级快照，仅改测试库，不更改发布的迁移。
    await e.deps.db.runAsync('INSERT INTO schema_migrations(version,applied_at) VALUES(999,?)', [e.clock.t]);
    const m = meter(e.deps.db);
    await recoverOnStartup({ ...e.deps, db: m.db });
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'queued');
    assert.equal((await e.deps.db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', [MARKER]))?.value, '999');
    assert.equal(m.statements.filter(s => s.startsWith('UPDATE meals SET status = CASE')).length, 1);
  } finally { e.cleanup(); }
});

test('C6 并发启动只有一次全表修复；不会漏掉已恢复任务', async () => {
  const e = await seeded();
  try {
    await e.deps.db.runAsync("UPDATE meals SET status='processing' WHERE id=?", [e.mealId]);
    const m = meter(e.deps.db);
    await Promise.all(Array.from({ length: 20 }, () => recoverOnStartup({ ...e.deps, db: m.db })));
    assert.equal(m.statements.filter(s => s.startsWith('UPDATE meals SET status = CASE')).length, 1);
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'queued');
  } finally { e.cleanup(); }
});

test('C6 网关任务不会因本地启动修复被重排；终态与统计日不变', async () => {
  const e = await seeded();
  try {
    await e.deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES(?,?)", [`ai_gateway_operation:${e.jobId}`, 'synthetic-operation']);
    await e.deps.db.runAsync("UPDATE ai_jobs SET state='processing',locked_at=? WHERE id=?", [e.clock.t - 100, e.jobId]);
    const before = await e.deps.db.getFirstAsync('SELECT statistics_date,captured_at_utc FROM meals WHERE id=?', [e.mealId]);
    assert.equal(await recoverOnStartup(e.deps), 0);
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'processing');
    assert.deepEqual(await e.deps.db.getFirstAsync('SELECT statistics_date,captured_at_utc FROM meals WHERE id=?', [e.mealId]), before);
  } finally { e.cleanup(); }
});

function tree(entries: Record<string, string[]>): PhotoTreeReader {
  return { list: async p => { if (!(p in entries)) throw new Error('unreadable synthetic directory'); return entries[p]!; },
    info: async p => ({ exists: true, isDirectory: p in entries }) };
}

test('C7 异步枚举保留任意嵌套目录、tmp、无扩展名和特殊字符', async () => {
  const paths = await listPhotoTree(tree({ photos: ['a.jpg', 'tmp', 'nested.jpg', 'space #%.jpg', 'no-extension'],
    'photos/tmp': ['source.jpg'], 'photos/nested.jpg': ['inner.jpg', 'more'], 'photos/nested.jpg/more': ['x'] }));
  assert.deepEqual(paths.sort(), ['photos/a.jpg', 'photos/tmp/source.jpg', 'photos/nested.jpg/inner.jpg',
    'photos/nested.jpg/more/x', 'photos/space #%.jpg', 'photos/no-extension'].sort());
});

test('C7 空目录和缺失目录不产生孤儿；根不是目录时拒绝扫描', async () => {
  assert.deepEqual(await listPhotoTree({ list: async () => [], info: async () => ({ exists: false, isDirectory: false }) }), []);
  assert.deepEqual(await listPhotoTree(tree({ photos: [] })), []);
  await assert.rejects(listPhotoTree({ list: async () => [], info: async () => ({ exists: true, isDirectory: false }) }), /照片目录不可读/);
});

test('C7 list/stat 失败不能被当作完整枚举；再次调用可以恢复', async () => {
  const reader = tree({ photos: ['a.jpg', 'b.jpg'] });
  const original = reader.info;
  reader.info = async p => { if (p.endsWith('b.jpg')) throw new Error('synthetic stat failure'); return original(p); };
  await assert.rejects(listPhotoTree(reader), /synthetic stat failure/);
  reader.info = original;
  assert.equal((await listPhotoTree(reader)).length, 2);
  reader.list = async () => { throw new Error('synthetic list failure'); };
  await assert.rejects(listPhotoTree(reader), /synthetic list failure/);
});

test('C7 扫描期间文件消失可以跳过；不猜测其类型或删除其他文件', async () => {
  const reader = tree({ photos: ['a.jpg', 'gone.jpg'] });
  const original = reader.info;
  reader.info = async p => p.endsWith('gone.jpg') ? { exists: false, isDirectory: false } : original(p);
  assert.deepEqual(await listPhotoTree(reader), ['photos/a.jpg']);
});

for (const name of ['../outside', '..', '.', 'nested/path', 'back\\slash', '']) {
  test(`C7 拒绝异常目录条目 ${JSON.stringify(name)}`, async () => {
    await assert.rejects(listPhotoTree(tree({ photos: [name] })), /照片目录条目无效/);
  });
}

test('C7 大目录 stat 并发有界（32），扫描数真实计数，不遗漏文件', async () => {
  const names = Array.from({ length: 4097 }, (_, i) => `${i}.jpg`);
  let active = 0, max = 0, stats = 0, lists = 0;
  const got = await listPhotoTree({
    list: async () => { lists++; return names; },
    info: async p => {
      stats++; active++; max = Math.max(max, active);
      await new Promise<void>(resolve => setImmediate(resolve)); active--;
      return { exists: true, isDirectory: p === 'photos' };
    },
  });
  assert.equal(got.length, 4097); assert.equal(new Set(got).size, 4097);
  assert.equal(lists, 1); assert.equal(stats, 4098); assert.equal(max, 32);
});

test('C7 异步枚举仍保留共享引用主图/缩略图，只返回真正孤儿和 tmp', async () => {
  const reader = tree({ photos: ['shared.jpg', 'shared.thumb.jpg', 'other.jpg', 'tmp'], 'photos/tmp': ['source.jpg'] });
  const files = { listAllPhotos: () => listPhotoTree(reader) } as FileOps;
  const refs = ['photos/shared.jpg', 'photos/shared.jpg'];
  assert.deepEqual((await findOrphanPhotos(files, refs)).sort(), ['photos/other.jpg', 'photos/tmp/source.jpg'].sort());
});

test('C7 扫描锁仍等待照片写入完整提交，新照片写入不穿过引用快照', async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const events: string[] = [];
  const writer = withLocalActivity(async () => { events.push('write'); entered.resolve(); await release.promise; events.push('committed'); }, true);
  await entered.promise;
  const scan = withPhotoScan(async () => { events.push('scan'); await new Promise<void>(r => setImmediate(r)); events.push('scan-done'); });
  const next = withLocalActivity(async () => { events.push('next-write'); }, true);
  release.resolve();
  await Promise.all([writer, scan, next]);
  assert.deepEqual(events, ['write', 'committed', 'scan', 'scan-done', 'next-write']);
});


for (const version of [1, 8, 12, 13]) {
  test(`C6/C7 旧 schema ${version} 合成快照原地升级后记录、引用与营养保留，隐私照常收敛`, async () => {
    const env = await makeEnv();
    const raw = new DatabaseSync(':memory:');
    const exec: SqlExecutor = {
      execAsync: async s => { raw.exec(s); },
      runAsync: async (s, p: SqlValue[] = []) => ({ changes: Number(raw.prepare(s).run(...p).changes) }),
      getFirstAsync: async <T>(s: string, p: SqlValue[] = []) => (raw.prepare(s).get(...p) as T | undefined) ?? null,
      getAllAsync: async <T>(s: string, p: SqlValue[] = []) => raw.prepare(s).all(...p) as T[],
    };
    const db = createSerializedDatabase(exec);
    try {
      await applyPragmas(db);
      await db.execAsync('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY NOT NULL,applied_at INTEGER NOT NULL)');
      for (const migration of MIGRATIONS.filter(m => m.version <= version)) {
        await db.execAsync(migration.sql);
        await db.runAsync('INSERT INTO schema_migrations VALUES(?,?)', [migration.version, env.clock.t]);
      }
      const now = env.clock.t;
      for (const [id, deleted] of [['live', false], ['tombstone', true]] as const) {
        await db.runAsync(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at,deleted_at)
          VALUES(?,?,?,?,?,'processing',?,?,?)`, [id, 'op-' + id, now, 480, '2026-11-20', now, now, deleted ? now : null]);
        await db.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
          VALUES(?,?,?,?,1,'camera',?,?)`, ['p-' + id, id, 'photos/' + id + '.jpg', '0'.repeat(64), deleted ? 'deleted' : 'local_saved', now]);
        await db.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,raw_content_excerpt,created_at,updated_at)
          VALUES(?,?,'recognize_photo',?,?,'failed_final','fixture',?,?,?,?)`,
        ['j-' + id, 'key-' + id, id, 'p-' + id, '{"task_description":"synthetic-private","keep":true}', 'synthetic-excerpt', now, now]);
      }
      if (version >= 2) await db.runAsync(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
        source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
        VALUES('f-live','live',1,'合成米饭','active',321,300,350,3,2,60,'ai_fallback','fixture','fixture','[]',?,'p-live','j-live',0)`, [now]);
      const foodBefore = version >= 2 ? await db.getAllAsync('SELECT id,kcal_est,protein_g,fat_g,carbs_g FROM food_items') : [];
      const photosBefore = await db.getAllAsync('SELECT id,meal_id,relative_path FROM meal_photos ORDER BY id');
      await migrate(db, now);
      const deps = { ...env.deps, db };
      await recoverOnStartup(deps);
      await deferredStartupMaintenance(deps);
      assert.equal((await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM meals'))?.n, 2);
      assert.equal((await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM ai_jobs'))?.n, 2);
      assert.deepEqual(await db.getAllAsync('SELECT id,meal_id,relative_path FROM meal_photos ORDER BY id'), photosBefore);
      assert.deepEqual(await db.getAllAsync('SELECT id,kcal_est,protein_g,fat_g,carbs_g FROM food_items'), foodBefore);
      assert.equal((await db.getFirstAsync<{ status: string }>("SELECT status FROM meals WHERE id='live'"))?.status, version >= 2 ? 'completed' : 'failed_final');
      const deletedJob = await db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null }>("SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id='j-tombstone'");
      assert.deepEqual(JSON.parse(deletedJob!.result_json), { keep: true });
      assert.equal(deletedJob?.raw_content_excerpt, null);
      assert.equal((await db.getFirstAsync<{ secure_delete: number }>('PRAGMA secure_delete'))?.secure_delete, 1);
      const m = meter(db);
      await recoverOnStartup({ ...deps, db: m.db });
      assert.equal(m.statements.length, 1, '升级修复已落标记，重启不重复全表写入');
    } finally { raw.close(); env.cleanup(); }
  });
}


test('C6 标记之后新建的待运行纠正仍在首屏前定向收敛镜像，不因旧快照跳过', async () => {
  const e = await seeded();
  try {
    await recoverOnStartup(e.deps);
    // 与现有新增纠正写入形状一致：任务queued，但餐食仍保留先前failed_final且无有效食物。
    await e.deps.db.runAsync("UPDATE meals SET status='failed_final' WHERE id=?", [e.mealId]);
    const m = meter(e.deps.db);
    await recoverOnStartup({ ...e.deps, db: m.db });
    assert.equal((await findMealRecord(e.deps.db, e.mealId))?.meal_status, 'queued');
    const sweeps = m.statements.filter(s => s.startsWith('UPDATE meals SET status = CASE'));
    assert.equal(sweeps.length, 1);
    assert.match(sweeps[0]!, /AND id IN \(\?\)/);
  } finally { e.cleanup(); }
});


test('C6 大量在途任务的定向镜像修复按200参数分批，首屏前全部收敛', async () => {
  const e = await seeded();
  try {
    await recoverOnStartup(e.deps);
    await e.deps.db.transaction(async tx => {
      await tx.runAsync(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<449)
        INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at)
        SELECT 'active-'||i,'op-active-'||i,?,480,'2026-11-20','failed_final',?,? FROM n`, [e.clock.t, e.clock.t, e.clock.t]);
      await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
        SELECT 'p-'||id,id,'photos/'||id||'.jpg',?,1,'camera','local_saved',? FROM meals WHERE id LIKE 'active-%'`, ['0'.repeat(64), e.clock.t]);
      await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,created_at,updated_at)
        SELECT 'j-'||id,'key-'||id,'recognize_photo',id,'p-'||id,'queued','fixture',?,? FROM meals WHERE id LIKE 'active-%'`, [e.clock.t, e.clock.t]);
    });
    const m = meter(e.deps.db);
    await recoverOnStartup({ ...e.deps, db: m.db });
    assert.equal((await e.deps.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM meals WHERE id LIKE 'active-%' AND status='queued'"))?.n, 450);
    const updates = m.statements.filter(s => s.startsWith('UPDATE meals SET status = CASE'));
    assert.equal(updates.length, 3);
    assert.ok(updates.every(s => /AND id IN/.test(s) && (s.match(/\?/g)?.length ?? 0) <= 201));
  } finally { e.cleanup(); }
});


test('C6 修复标记限于当前数据集；清除数据后必须重新修复，不能跨账号复用', async () => {
  const left = await seeded(), right = await seeded();
  try {
    await recoverOnStartup(left.deps);
    assert.equal(await right.deps.db.getFirstAsync('SELECT value FROM app_settings WHERE key=?', [MARKER]), null);
    await right.deps.db.runAsync("UPDATE meals SET status='processing' WHERE id=?", [right.mealId]);
    await recoverOnStartup(right.deps);
    assert.equal((await findMealRecord(right.deps.db, right.mealId))?.meal_status, 'queued');
    await clearAllData(left.deps);
    assert.equal(await left.deps.db.getFirstAsync('SELECT value FROM app_settings WHERE key=?', [MARKER]), null);
    await recoverOnStartup(left.deps);
    assert.ok(await left.deps.db.getFirstAsync('SELECT value FROM app_settings WHERE key=?', [MARKER]));
    assert.equal((await right.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM meals'))?.n, 1);
  } finally { left.cleanup(); right.cleanup(); }
});

/** 当前在途餐食的镜像快照；用来确认冷启动后定向同步已无可写内容。 */
async function activeMirror(db: SqlDatabase) {
  return db.getAllAsync<{ id: string; status: string; updated_at: number }>(`SELECT id,status,updated_at FROM meals
    WHERE id IN (SELECT meal_id FROM ai_jobs WHERE state IN ('queued','processing','retry_wait')) ORDER BY id`);
}

test('C6 托管在途任务镜像已一致：冷启动只有两条只读 SQL，不开写事务，原操作标识与任务原样保留', async () => {
  const e = await seeded();
  try {
    await recoverOnStartup(e.deps);
    const operation = `ai_gateway_operation:${e.jobId}`;
    await e.deps.db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [operation, String(e.clock.t - 100)]);
    await e.deps.db.runAsync("UPDATE ai_jobs SET state='processing',locked_at=?,attempts=1 WHERE id=?", [e.clock.t - 100, e.jobId]);
    await e.deps.db.runAsync("UPDATE meals SET status='processing' WHERE id=?", [e.mealId]);
    const meals = await e.deps.db.getAllAsync('SELECT * FROM meals ORDER BY id');
    const jobs = await e.deps.db.getAllAsync('SELECT * FROM ai_jobs ORDER BY id');
    const m = meter(e.deps.db);
    assert.equal(await recoverOnStartup({ ...e.deps, db: m.db }), 0);
    assert.equal(m.statements.length, 2);
    assert.ok(m.statements.every(s => /^SELECT/.test(s)));
    let notified = 0;
    assert.equal(await recoverOnStartup({ ...e.deps, db: instrumentCloudSyncWrites(e.deps.db, () => { notified += 1; }) }), 0);
    assert.equal(notified, 0, '没有写入就不通知同步');
    assert.deepEqual(await e.deps.db.getAllAsync('SELECT * FROM meals ORDER BY id'), meals);
    assert.deepEqual(await e.deps.db.getAllAsync('SELECT * FROM ai_jobs ORDER BY id'), jobs);
    assert.equal((await e.deps.db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', [operation]))?.value, String(e.clock.t - 100));
  } finally { e.cleanup(); }
});

const driftCases = [
  { name: '托管 processing 与镜像一致', job: 'processing', meal: 'processing', gateway: true, writes: false, after: 'processing' },
  { name: 'retry_wait 镜像仍停在 processing', job: 'retry_wait', meal: 'processing', writes: true, after: 'retry_wait' },
  { name: 'queued 纠正保留当前有效食物', job: 'queued', meal: 'completed', foods: true, writes: false, after: 'completed' },
  { name: 'queued 纠正但镜像停在 failed_final', job: 'queued', meal: 'failed_final', writes: true, after: 'queued' },
  { name: '已删除餐食不参与镜像', job: 'queued', meal: 'failed_final', deleted: true, writes: false, after: 'failed_final' },
] as const;
for (const c of driftCases) {
  test(`C6 冷启动预检与定向同步一致：${c.name}`, async () => {
    const e = await seeded();
    try {
      await recoverOnStartup(e.deps);
      if ('gateway' in c) await e.deps.db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [`ai_gateway_operation:${e.jobId}`, String(e.clock.t)]);
      await e.deps.db.runAsync('UPDATE ai_jobs SET state=?,locked_at=? WHERE id=?', [c.job, c.job === 'processing' ? e.clock.t - 1 : null, e.jobId]);
      await e.deps.db.runAsync('UPDATE meals SET status=?,deleted_at=? WHERE id=?', [c.meal, 'deleted' in c ? e.clock.t : null, e.mealId]);
      if ('foods' in c) await e.deps.db.runAsync(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
        source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
        SELECT 'f-drift',meal_id,1,'合成米饭','active',200,180,220,4,1,40,'ai_fallback','fixture','fixture','[]',?,photo_id,id,0 FROM ai_jobs WHERE id=?`,
      [e.clock.t, e.jobId]);
      const m = meter(e.deps.db);
      await recoverOnStartup({ ...e.deps, db: m.db });
      assert.equal(m.statements.some(s => s.startsWith('UPDATE meals SET status = CASE')), c.writes);
      assert.equal(m.statements.length, c.writes ? 3 : 2);
      assert.equal((await e.deps.db.getFirstAsync<{ status: string }>('SELECT status FROM meals WHERE id=?', [e.mealId]))?.status, c.after);
      // 跳过与否都不能留下待同步的镜像：再对全部在途餐食同步一次，不应改写任何行。
      const before = await activeMirror(e.deps.db);
      await e.deps.db.transaction(tx => syncMealStatusFromJobs(tx, e.clock.t + 1, before.map(row => row.id)));
      assert.deepEqual(await activeMirror(e.deps.db), before);
    } finally { e.cleanup(); }
  });
}
