import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { test } from 'node:test';
import { aggregateDashboard, progress, type DashboardMeal } from '../src/domain/dashboard/dashboard.ts';
import { saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { cancelMeal, createMealWithPhotoAndJob } from '../src/infrastructure/persistence/mealRepository.ts';
import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import type { SqlDatabase } from '../src/infrastructure/persistence/sqlDatabase.ts';
import { makeEnv, makeTempDir, openNodeDb, VALID_RECOGNITION } from './helpers/nodeAdapters.ts';

// Synthetic fixtures are test-only. Production has no seed foods or target plan.
const NOW = Date.UTC(2026, 9, 27, 4);
async function meal(db: SqlDatabase, id = 'a', date = '2026-10-27', status = 'completed') {
  await createMealWithPhotoAndJob(db, { clientOpId: id, mealId: id, photoId: `p-${id}`, jobId: `j-${id}`,
    relativePath: `photos/${id}.jpg`, sha256: 'a'.repeat(64), byteSize: 10, width: 10, height: 10,
    captureSource: 'camera', capturedAtUtc: NOW, tzOffsetMin: 480, statisticsDate: date, promptVersion: 'test', now: NOW });
  await db.runAsync('UPDATE meals SET status=? WHERE id=?', [status, id]);
}
async function food(db: SqlDatabase, id: string, mealId: string, kcal = 123.45, status = 'active', revision = 1) {
  await db.runAsync(`INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,
    kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index)
    VALUES (?,?,?,'测试食品',?,?,?,?,10.25,5.5,20.75,'database','test-only','fixture-v1','测试数据',?,?,?,0)`,
  [id, mealId, revision, status, kcal, kcal * 0.8, kcal * 1.2, NOW, `p-${mealId}`, `j-${mealId}`]);
}
async function plan(db: SqlDatabase, id = 'plan', effective = NOW, confirmed: number | null = NOW) {
  // M1-2 requires an explicitly saved eligible profile before showing a target.
  if (!(await db.getFirstAsync('SELECT id FROM health_profiles'))) {
    await saveHealthProfile(db, { age: 30, heightCm: 180, weightKg: 80, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, NOW);
  }
  await db.runAsync(`INSERT INTO nutrition_plans (id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version) VALUES (?,?,?,2000,100,60,250,'test-only-formula-v1')`,
    [id, effective, confirmed]);
}
async function withDb(fn: (db: SqlDatabase) => Promise<void>) {
  const env = await makeEnv();
  try { await fn(env.deps.db); } finally { env.cleanup(); }
}

test('首页：无记录为零，目标未设置，不生成示例计划或食品', () => withDb(async (db) => {
  const data = await loadDashboard(db, NOW, 480);
  assert.equal(data.statisticsDate, '2026-10-27');
  assert.equal(data.total?.kcal, 0);
  assert.equal(data.target, null);
  assert.equal(data.remaining, null);
  assert.deepEqual(data.meals, []);
  assert.equal((await db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM food_items'))?.n, 0);
}));

test('首页：按当前食物快照重新求和，保留内部精度、区间与三大营养素', () => withDb(async (db) => {
  await meal(db); await food(db, 'f1', 'a'); await food(db, 'f2', 'a'); await plan(db);
  const data = await loadDashboard(db, NOW, 480);
  assert.equal(data.total?.kcal, 246.9);
  assert.equal(data.total?.protein, 20.5);
  assert.equal(data.total?.fat, 11);
  assert.equal(data.total?.carbs, 41.5);
  assert.ok(Math.abs(data.total!.low - 197.52) < 1e-8);
  assert.equal(data.remaining, 1753.1);
}));

test('首页：M0 已识别仅有份量，热量保持未知，不按名称猜营养', () => withDb(async (db) => {
  await meal(db);
  await db.runAsync("UPDATE ai_jobs SET state='completed',result_json=?", [VALID_RECOGNITION]);
  const data = await loadDashboard(db, NOW, 480);
  assert.deepEqual(data.meals[0]!.names, ['米饭']);
  assert.equal(data.total, null);
  assert.equal(data.incompleteCount, 1);
}));

test('首页：待识别、处理中、重试和失败不计入，即便有旧快照', () => withDb(async (db) => {
  for (const status of ['queued', 'processing', 'retry_wait', 'failed_final', 'local_saved']) {
    await meal(db, status, '2026-10-27', status); await food(db, status, status);
  }
  const data = await loadDashboard(db, NOW, 480);
  assert.equal(data.total, null);
  assert.equal(data.incompleteCount, 5);
}));

test('首页：待确认、已删除与过期 revision 食物不累计，部分结果提示不完整', () => withDb(async (db) => {
  await meal(db); await food(db, 'ok', 'a'); await food(db, 'confirm', 'a', 500, 'needs_confirmation');
  await food(db, 'old', 'a', 500, 'active', 2); await food(db, 'deleted', 'a', 500, 'deleted'); await plan(db);
  const data = await loadDashboard(db, NOW, 480);
  assert.equal(data.total?.kcal, 123.45);
  assert.equal(data.remaining, null);
  assert.equal(data.incompleteCount, 1);
}));

test('首页：修改快照、餐食跨日移动、删除后重查同步，不使用缓存累计', () => withDb(async (db) => {
  await meal(db); await food(db, 'f', 'a');
  await db.transaction(async (tx) => {
    await tx.runAsync("UPDATE meals SET revision=2 WHERE id='a'");
    await tx.runAsync("UPDATE food_items SET meal_revision=2,kcal_est=150,kcal_low=100,kcal_high=200 WHERE id='f'");
  });
  assert.equal((await loadDashboard(db, NOW, 480)).total?.kcal, 150);
  await db.runAsync("UPDATE meals SET statistics_date='2026-10-26' WHERE id='a'");
  assert.equal((await loadDashboard(db, NOW, 480)).meals.length, 0);
  await db.runAsync("UPDATE meals SET statistics_date='2026-10-27' WHERE id='a'");
  await cancelMeal(db, 'a', NOW);
  const data = await loadDashboard(db, NOW, 480);
  assert.equal(data.total?.kcal, 0);
  assert.equal(data.meals.length, 0);
}));

test('首页：按已保存统计日查询，凌晨 04:00 和时区边界正确', () => withDb(async (db) => {
  await meal(db, 'yesterday', '2026-10-26'); await meal(db, 'today');
  const cutoff = Date.UTC(2026, 9, 26, 20); // China 27th 04:00
  assert.equal((await loadDashboard(db, cutoff - 1, 480)).meals[0]!.id, 'yesterday');
  assert.equal((await loadDashboard(db, cutoff, 480)).meals[0]!.id, 'today');
  assert.equal((await loadDashboard(db, cutoff, -300)).statisticsDate, '2026-10-26');
}));

test('首页：仅选已确认且已生效的最新目标，未来和草稿不生效', () => withDb(async (db) => {
  await plan(db, 'old', NOW - 100); await plan(db, 'new', NOW - 50);
  await db.runAsync("UPDATE nutrition_plans SET kcal_target=2200 WHERE id='new'");
  await plan(db, 'future', NOW + 1); await plan(db, 'draft', NOW, null);
  await plan(db, 'future-confirm', NOW, NOW + 100);
  assert.equal((await loadDashboard(db, NOW, 480)).target?.kcal, 2200);
}));

test('首页：同餐多照片/多任务不倍增营养，超过 50 餐仍全部统计', () => withDb(async (db) => {
  for (let i = 0; i < 55; i++) { await meal(db, `${i}`); await food(db, `f${i}`, `${i}`, 10); }
  await db.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
    SELECT 'extra',meal_id,'photos/extra.jpg',sha256,byte_size,width,height,capture_source,status,created_at FROM meal_photos LIMIT 1`);
  const data = await loadDashboard(db, NOW, 480);
  assert.equal(data.meals.length, 55); assert.equal(data.total?.kcal, 550);
}));

test('首页：SQLite 约束拒绝负值、倒置区间、缺少来源及无效目标', () => withDb(async (db) => {
  await meal(db); await food(db, 'f', 'a'); await plan(db);
  for (const sql of ["UPDATE food_items SET kcal_est=-1", "UPDATE food_items SET kcal_low=999",
    "UPDATE food_items SET kcal_high=1", "UPDATE food_items SET protein_g=-1",
    "UPDATE food_items SET source_ref=''", "UPDATE nutrition_plans SET kcal_target=0"]) {
    await assert.rejects(db.runAsync(sql), /CHECK/);
  }
}));

test('首页：纯聚合拒绝 NaN、Infinity、非法区间和未完成餐食，进度截断但不篡改摄入', () => {
  const m: DashboardMeal = { id: 'a', capturedAt: NOW, tzOffset: 480, mealType: null, status: 'completed', names: [], photoPath: null,
    nutrition: { kcal: 2100, low: 1900, high: 2300, protein: 100, fat: 60, carbs: 250 }, incomplete: false };
  const target = { kcal: 2000, protein: 100, fat: 60, carbs: 250, methodVersion: 'test' };
  assert.equal(aggregateDashboard('2026-10-27', [m], target).remaining, -100);
  for (const n of [{ ...m.nutrition!, kcal: NaN }, { ...m.nutrition!, fat: Infinity }, { ...m.nutrition!, low: 9999 }]) {
    assert.equal(aggregateDashboard('d', [{ ...m, nutrition: n }], target).total, null);
  }
  assert.equal(progress(2100, 2000), 1);
  assert.equal(progress(null, 2000), null);
  assert.equal(progress(0, undefined), null);
  assert.equal(progress(0, 2000), 0);
  assert.equal(aggregateDashboard('d', [], { ...target, kcal: 0 }).target, null);
});

test('首页：数据库读取错误向上抛出供 UI 显示重试，不回退伪造零摄入', () => withDb(async (db) => {
  const broken: SqlDatabase = { ...db, readTransaction: async () => { throw new Error('read failure'); } };
  await assert.rejects(loadDashboard(broken, NOW, 480), /read failure/);
}));

test('迁移：已发布 v1 原样升级 v2，保留餐食和任务，重启幂等', async () => {
  const temp = makeTempDir('m1-upgrade-');
  const path = join(temp.dir, 'v1.sqlite');
  try {
    const raw = new DatabaseSync(path);
    raw.exec(MIGRATIONS[0]!.sql);
    raw.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL);
      INSERT INTO schema_migrations VALUES(1,0);
      INSERT INTO meals (id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at,deleted_at)
        VALUES('old','op',0,480,'2026-10-26',NULL,'queued',1,0,0,NULL);`);
    raw.close();
    const first = await openNodeDb(path);
    try {
      assert.equal((await first.db.getFirstAsync<{ id: string }>('SELECT id FROM meals'))?.id, 'old');
      assert.equal(await migrate(first.db), MIGRATIONS.length);
      assert.equal((await first.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM nutrition_plans'))?.n, 0);
    } finally { first.close(); }
    const second = await openNodeDb(path);
    try { assert.equal(await migrate(second.db), MIGRATIONS.length); } finally { second.close(); }
  } finally { temp.cleanup(); }
});
