import test from 'node:test';
import assert from 'node:assert/strict';
import { clearAllData, resumeDataClear, KEY_SETTING_KEYS } from '../src/application/clearData.ts';
import { clearCache } from '../src/application/clearCache.ts';
import { initializeSyncState, saveWeightEntry } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { cachedPreparedImage, cachePreparedImage, preparedImageFence } from '../src/infrastructure/photos/preparedImageCache.ts';
import { createRemoteRecipeCatalog } from '../src/infrastructure/recipes/remoteCatalog.ts';
import { isMaintenanceActive, withLocalActivity } from '../src/infrastructure/maintenanceLock.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { setMealType } from '../src/infrastructure/persistence/mealRepository.ts';
import { confirmNutritionPlan, prepareNutritionPlan, saveHealthProfile, skipHealthOnboarding } from '../src/infrastructure/persistence/healthRepository.ts';
import { makeEnv, writeFakePhoto, TEST_KEY } from './helpers/nodeAdapters.ts';

async function setup() {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const photo = await writeFakePhoto(env.srcDir, 'meal.jpg');
  const meal = await submitPhoto(env.deps, { clientOpId: 'clear', sourceUri: photo, captureSource: 'camera', width: 1, height: 1, recognizeWithConsent: true });
  await runPendingJobs(env.deps);
  await env.deps.files.copyIn(photo, 'photos/tmp/leftover.jpg');
  await saveHealthProfile(env.deps.db, { age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, env.clock.t);
  await skipHealthOnboarding(env.deps.db);
  await env.deps.db.runAsync("INSERT INTO app_settings VALUES('deepseek_key_paused_reason','insufficient_balance')");
  return { env, meal, photo };
}
const tables = ['meals', 'meal_photos', 'food_items', 'ai_jobs', 'job_cost_consents', 'job_request_attempts', 'nutrition_plans', 'health_profiles'];
test('清除缓存移除食谱与图片缓存，保留照片、账号状态、历史数据和待同步操作', async () => {
  const { env, photo } = await setup();
  const { deps } = env;
  try {
    await initializeSyncState(deps.db, { ownerUserId: 'synthetic-owner', datasetId: 'synthetic-dataset', deviceId: 'synthetic-device' }, deps.now());
    await saveWeightEntry(deps.db, { id: 'weight-1', measuredAt: deps.now(), weightKg: 70, now: deps.now() });
    await prepareNutritionPlan(deps.db, 'plan-1', 1, deps.now());
    await confirmNutritionPlan(deps.db, 'plan-1', deps.now());
    await env.secrets.setItemAsync('test.account.session', 'synthetic-session');
    const recipe = { id: 'r01010101', name: '清蒸豆腐', category: 'vegetable_dish', difficulty: 1,
      ingredients: ['豆腐'], alcoholic: false, cover_revision: 'a'.repeat(24), tutorial: '豆腐 200g' };
    let online = true;
    const catalog = createRemoteRecipeCatalog(deps.db, 'https://recipes.example.test', async () => online, async input =>
      Response.json(String(input).endsWith(recipe.id) ? recipe : { catalog_version: 'test', recipes: [recipe] }));
    await catalog.list();
    await catalog.detail(recipe.id);
    const image = { base64: 'c3ludGhldGlj', sha256: 'a'.repeat(64), width: 1, height: 1 };
    const inflight = preparedImageFence();
    cachePreparedImage(photo, image, inflight);
    assert.ok(cachedPreparedImage(photo));
    assert.ok(await deps.db.getFirstAsync('SELECT 1 FROM sync_outbox'));
    const protectedTemp = 'photos/tmp/referenced.jpg';
    await deps.files.copyIn(photo, protectedTemp);
    await deps.db.runAsync('UPDATE meal_photos SET relative_path=?', [protectedTemp]);
    const paths = (await deps.files.listAllPhotos()).filter(path => path !== 'photos/tmp/leftover.jpg').sort();
    const hashes = await Promise.all(paths.map(path => deps.files.sha256(path)));
    const preserved = [...tables, 'weight_entries', 'sync_outbox', 'sync_state'];
    const readData = () => Promise.all(preserved.map(table => deps.db.getAllAsync(`SELECT * FROM ${table}`)));
    const before = await readData();
    const secrets = new Map(env.secrets.dump());
    let temporaryCleanups = 0;
    const files = { ...deps.files, clearTemporaryCache: async () => { temporaryCleanups++; } };

    await clearCache({ ...deps, recipeCatalog: catalog, files });
    assert.equal(temporaryCleanups, 1);
    assert.equal(catalog.peek(recipe.id), undefined);
    online = false;
    await assert.rejects(catalog.list(), /recipes_unavailable/);
    await assert.rejects(catalog.detail(recipe.id), /recipes_unavailable/);
    cachePreparedImage(photo, image, inflight);
    assert.equal(cachedPreparedImage(photo), undefined, '清理前启动的处理任务不能回填旧缓存');
    assert.deepEqual(await readData(), before);
    assert.deepEqual((await deps.files.listAllPhotos()).sort(), paths);
    assert.deepEqual(await Promise.all(paths.map(path => deps.files.sha256(path))), hashes);
    assert.deepEqual(env.secrets.dump(), secrets);
    assert.equal(await deps.db.getFirstAsync('SELECT * FROM data_clear_progress'), null);
    online = true;
    assert.equal((await catalog.list()).value.recipes[0]?.id, recipe.id);
  } finally { env.cleanup(); }
});
test('clear all data preserves migrations, three SecureStore entries and Key pause only; deletes tmp; reenters onboarding and is repeatable', async () => {
  const { env, photo } = await setup();
  try {
    const secrets = new Map(env.secrets.dump()); assert.equal(secrets.size, 3);
    const migrations = await env.deps.db.getAllAsync('SELECT * FROM schema_migrations');
    // 主图 + 缩略图 + tmp 里的残留原图
    assert.equal((await env.deps.files.listAllPhotos()).length, 3);
    await clearAllData(env.deps);
    for (const table of tables) assert.deepEqual(await env.deps.db.getAllAsync(`SELECT * FROM ${table}`), [], table);
    assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM schema_migrations'), migrations);
    assert.deepEqual(env.secrets.dump(), secrets);
    assert.deepEqual((await env.deps.db.getAllAsync<Record<string, unknown>>('SELECT * FROM app_settings')).map(row => ({ ...row })), [{ key: KEY_SETTING_KEYS[0], value: 'insufficient_balance' }]);
    assert.deepEqual(await env.deps.files.listAllPhotos(), []);
    assert.equal(await resumeDataClear(env.deps), true);
    await submitPhoto(env.deps, { clientOpId: 'again', sourceUri: photo, captureSource: 'camera', width: 1, height: 1 });
    await clearAllData(env.deps);
    assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM meals'), []);
    await skipHealthOnboarding(env.deps.db);
    assert.equal(await resumeDataClear(env.deps), false);
  } finally { env.cleanup(); }
});
test('file failure persists remaining paths; restart retries files without clearing database again', async () => {
  const { env } = await setup();
  try {
    const remove = env.deps.files.remove; let attempts = 0;
    env.deps.files.remove = async path => { if (++attempts === 2) throw new Error('disk unavailable'); await remove(path); };
    await assert.rejects(clearAllData(env.deps), /数据已清除，照片清理待重试/);
    assert.equal(isMaintenanceActive(), true);
    const progress = await env.deps.db.getFirstAsync<{ paths_json: string }>('SELECT * FROM data_clear_progress');
    // 清单按批（25 个）写：第 2 个文件失败时整批都还没删完，所以清单仍保留这一批。
    // 重启时逐张 exists 检查，幂等；这里只要求「待删清单没有丢」。
    assert.ok(JSON.parse(progress!.paths_json).length > 0, '失败后仍保留待删清单');
    // An independent sentinel demonstrates restart never replays DELETEs.
    await env.deps.db.runAsync("INSERT INTO app_settings VALUES('sentinel','keep')");
    const tx = env.deps.db.transaction;
    env.deps.db.transaction = work => tx(executor => work({ ...executor, runAsync: (sql, params) => {
      assert.ok(!sql.startsWith('DELETE FROM'), 'must not replay business/database clear');
      return executor.runAsync(sql, params);
    } }));
    env.deps.files.remove = remove;
    assert.equal(await resumeDataClear(env.deps), true);
    env.deps.db.transaction = tx;
    assert.ok(await env.deps.db.getFirstAsync("SELECT * FROM app_settings WHERE key='sentinel'"));
    assert.deepEqual(await env.deps.files.listAllPhotos(), []);
    assert.equal(isMaintenanceActive(), false);
  } finally { env.cleanup(); }
});
test('database failure rolls back all rows and progress and never removes files', async () => {
  const { env } = await setup();
  try {
    const before = await Promise.all(tables.map(t => env.deps.db.getAllAsync(`SELECT * FROM ${t}`)));
    const paths = await env.deps.files.listAllPhotos();
    const transaction = env.deps.db.transaction;
    env.deps.db.transaction = work => transaction(tx => work({ ...tx, runAsync: async (sql, params) => {
      if (sql === 'DELETE FROM meal_photos') throw new Error('transaction failed');
      return tx.runAsync(sql, params);
    } }));
    await assert.rejects(clearAllData(env.deps), /transaction failed/);
    assert.deepEqual(await Promise.all(tables.map(t => env.deps.db.getAllAsync(`SELECT * FROM ${t}`))), before);
    assert.deepEqual(await env.deps.files.listAllPhotos(), paths);
    assert.equal(await env.deps.db.getFirstAsync('SELECT * FROM data_clear_progress'), null);
    assert.equal(isMaintenanceActive(), false);
  } finally { env.cleanup(); }
});
test('maintenance closes queue and edits immediately, then waits for photo activity before enumerating files', async () => {
  const { env, meal } = await setup();
  try {
    let release!: () => void;
    const activity = withLocalActivity(() => new Promise<void>(resolve => { release = resolve; }));
    let enumerated = false;
    const list = env.deps.files.listAllPhotos;
    env.deps.files.listAllPhotos = async () => { enumerated = true; return list(); };
    const clear = clearAllData(env.deps);
    assert.equal(isMaintenanceActive(), true);
    assert.equal(enumerated, false);
    await assert.rejects(setMealType(env.deps.db, meal.mealId, '午餐', env.clock.t), /正在清除/);
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'busy');
    await assert.rejects(withLocalActivity(async () => undefined), /正在清除/);
    release(); await activity; await clear;
    assert.equal(enumerated, true);
  } finally { env.cleanup(); }
});
for (const operation of ['queue', 'photo'] as const) test(`clear drains an actual in-flight ${operation} before database deletion`, async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    const photo = await writeFakePhoto(env.srcDir, 'waiting.jpg');
    const input = { clientOpId: 'waiting', sourceUri: photo, captureSource: 'camera' as const, width: 1, height: 1, recognizeWithConsent: true as const };
    let entered!: () => void; let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const waiting = new Promise<void>(resolve => { release = resolve; });
    let inFlight: Promise<unknown>;
    if (operation === 'queue') {
      await submitPhoto(env.deps, input);
      const { okCompletion, VALID_RECOGNITION } = await import('./helpers/nodeAdapters.ts');
      env.setResponder(async () => { entered(); await waiting; return okCompletion(VALID_RECOGNITION); });
      inFlight = runPendingJobs(env.deps);
    } else {
      const compress = env.deps.files.compressPhoto;
      env.deps.files.compressPhoto = async (from, main, thumb) => { entered(); await waiting; await compress(from, main, thumb); };
      inFlight = submitPhoto(env.deps, input);
    }
    await started;
    const clearing = clearAllData(env.deps);
    assert.equal(await env.deps.db.getFirstAsync('SELECT * FROM data_clear_progress'), null);
    release(); await inFlight; await clearing;
    for (const table of tables) assert.deepEqual(await env.deps.db.getAllAsync(`SELECT * FROM ${table}`), []);
    assert.deepEqual(await env.deps.files.listAllPhotos(), []);
  } finally { env.cleanup(); }
});

test('切换清理模式时恢复待扫描意图并完成文件与数据库清理', async () => {
  const { env } = await setup();
  const original = env.deps.files.listAllPhotos;
  try {
    await initializeSyncState(env.deps.db, { ownerUserId: 'owner-a', datasetId: 'dataset-a', deviceId: 'device-a' }, 1);
    await env.deps.db.runAsync("UPDATE sync_state SET generation=7 WHERE id=1");
    env.deps.files.listAllPhotos = async () => { throw new Error('synthetic enumeration failure'); };
    await assert.rejects(clearAllData(env.deps), /synthetic enumeration failure/);
    assert.ok(await env.deps.db.getFirstAsync('SELECT 1 FROM meals'));
    env.deps.files.listAllPhotos = original;
    await clearAllData(env.deps, { syncMode: 'generation_changed' });
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM meals'), null);
    assert.equal(await env.deps.db.getFirstAsync('SELECT 1 FROM meal_photo_file_deletions'), null);
    assert.deepEqual(await original(), []);
    const state = await env.deps.db.getFirstAsync<{ generation: number; disabled: number; reset_pending: number }>('SELECT generation,disabled,reset_pending FROM sync_state');
    assert.deepEqual({ ...state }, { generation: 0, disabled: 0, reset_pending: 0 });
  } finally { env.cleanup(); }
});
