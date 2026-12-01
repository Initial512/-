import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { DatasetLease, guardDatabaseWithLease } from '../src/application/accounts/datasets.ts';
import { createVisionGateway } from '../src/application/accounts/visionGateway.ts';
import { clearAllData } from '../src/application/clearData.ts';
import { cacheSize, clearCache } from '../src/application/clearCache.ts';
import { CloudSyncController, HEALTH_SYNC_CONSENT_VERSION, instrumentCloudSyncWrites } from '../src/application/cloudSync.ts';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { createMealDetailReader } from '../src/application/mealDetail.ts';
import { createMealEditing } from '../src/application/mealEditing.ts';
import { MealPhotoCloud } from '../src/application/mealPhotoCloud.ts';
import { createRecordsDataSource } from '../src/application/recordsData.ts';
import { askRecipeAssistant } from '../src/application/recipeAssistant.ts';
import { prepareStartupState } from '../src/application/startupQueries.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { APPEND_PREFIX } from '../src/domain/meals/appendOperation.ts';
import { initializeSyncState, saveWeightEntry } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import type { RemoteRecipeCatalog } from '../src/infrastructure/recipes/remoteCatalog.ts';
import { loadPlanningState, saveHealthProfile, skipHealthOnboarding } from '../src/infrastructure/persistence/healthRepository.ts';
import { completeJob, findMealRecord, listRecordDates, updateMealDate } from '../src/infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope, createSerializedDatabase, registerDatabaseScope, type SqlDatabase, type SqlExecutor, type SqlValue } from '../src/infrastructure/persistence/sqlDatabase.ts';
import { migrate } from '../src/infrastructure/persistence/migrations.ts';
import { auditTransactionNestingSource } from '../scripts/architecture-audit.ts';
import { makeEnv, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

const detailOf = (deps: Parameters<typeof loadLocalSnapshot>[0]) =>
  createMealDetailReader({ ...deps, verifiedKeyInstance: async () => null });

test('reads queued during recognition see the committed revision in home, records and detail', { timeout: 5000 }, async () => {
  const env = await makeEnv();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    const { deps } = env;
    const meal = await submitPhoto(deps, {
      clientOpId: 'concurrent-completion', sourceUri: await writeFakePhoto(env.srcDir, 'queue.jpg'),
      captureSource: 'camera', width: 10, height: 10,
    });
    const before = (await findMealRecord(deps.db, meal.mealId))!;
    await deps.db.runAsync("UPDATE ai_jobs SET state='processing' WHERE id=?", [before.job_id]);
    const writer: SqlDatabase = {
      ...deps.db,
      transaction: (task) => deps.db.transaction(async (tx) => {
        await task(tx);
        entered.resolve();
        await release.promise;
      }),
    };
    const completed = completeJob(writer, {
      jobId: before.job_id, now: deps.now(), httpStatus: 200, model: null, finishReason: null,
      promptTokens: null, completionTokens: null, totalTokens: null, latencyMs: 0, resultJson: VALID_RECOGNITION,
    });
    // Propagate an unexpected writer failure without leaving the synchronization gate pending.
    await Promise.race([entered.promise, completed]);
    let readFinished = false;
    const detail = detailOf(deps).read(meal.mealId).then(view => { readFinished = true; return view; });
    const home = loadLocalSnapshot(deps, false);
    const records = createRecordsDataSource(deps).loadDashboard(before.statistics_date);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(readFinished, false);
    release.resolve();

    const [outcome, view, snapshot, day] = await Promise.all([completed, detail, home, records]);
    assert.equal(outcome, 'committed');
    assert.equal(view.record?.revision, before.revision + 1);
    assert.equal(view.record?.job_state, 'completed');
    assert.equal(view.meal?.nutrition?.kcal, 195);
    assert.equal(view.degraded, false);
    assert.equal(snapshot.value.dashboard.status, 'fulfilled');
    assert.deepEqual(view.meal, snapshot.value.dashboard.value.meals[0]);
    assert.deepEqual(view.meal, day.meals[0]);
    assert.equal(env.calls.length, 0);
  } finally {
    release.resolve();
    env.cleanup();
  }
});
test('failed write and failed read transactions leave later detail reads usable, including after reopen', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const meal = await submitPhoto(deps, {
      clientOpId: 'rollback-recovery', sourceUri: await writeFakePhoto(env.srcDir, 'rollback.jpg'),
      captureSource: 'camera', width: 10, height: 10,
    });
    const before = await detailOf(deps).read(meal.mealId);
    const error = new Error('injected transaction failure');
    const failedWrite = deps.db.transaction(async (tx) => {
      await tx.runAsync("UPDATE meals SET status='completed',revision=revision+1 WHERE id=?", [meal.mealId]);
      throw error;
    });
    const failedRead = deps.db.readTransaction(async (tx) => {
      await tx.getFirstAsync('SELECT id FROM meals WHERE id=?', [meal.mealId]);
      throw error;
    });
    const outcomes = await Promise.allSettled([failedWrite, failedRead, detailOf(deps).read(meal.mealId)]);
    assert.deepEqual(outcomes, [
      { status: 'rejected', reason: error },
      { status: 'rejected', reason: error },
      { status: 'fulfilled', value: before },
    ]);
    env.nodeDb.close();
    const reopened = await openNodeDb(env.dbPath);
    try { assert.deepEqual(await detailOf({ ...deps, db: reopened.db }).read(meal.mealId), before); }
    finally { reopened.close(); }
  } finally { env.cleanup(); }
});
test('both meal-specific completed-job reads use the meal lookup with the shipped schema', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const meal = await submitPhoto(deps, {
      clientOpId: 'meal-query-plan', sourceUri: await writeFakePhoto(env.srcDir, 'plan.jpg'),
      captureSource: 'camera', width: 10, height: 10,
    });
    const plans: string[][] = [];
    async function explain(executor: SqlExecutor, sql: string, params?: SqlValue[]) {
      // Observe only the two detail queries affected by this change.
      if (!sql.includes("append_review.status')='pending'") && !sql.includes('SELECT j.idempotency_key,j.result_json,j.photo_id')) return;
      const rows = await executor.getAllAsync<{ detail: string }>('EXPLAIN QUERY PLAN ' + sql, params);
      plans.push(rows.map(row => row.detail));
    }
    const observe = (executor: SqlDatabase): SqlDatabase => registerDatabaseScope({
      ...executor,
      getFirstAsync: async <T>(sql: string, params?: SqlValue[]) => {
        await explain(executor, sql, params);
        return executor.getFirstAsync<T>(sql, params);
      },
      getAllAsync: async <T>(sql: string, params?: SqlValue[]) => {
        await explain(executor, sql, params);
        return executor.getAllAsync<T>(sql, params);
      },
    }, () => observe(createDatabaseScope(executor)));
    const db = observe(deps.db);
    const detail = await detailOf({ ...deps, db }).read(meal.mealId);
    assert.equal(detail.degraded, false);
    assert.equal(plans.length, 2);
    for (const plan of plans) {
      assert.ok(plan.some(step => /^SEARCH (ai_jobs|j)\b.*\(meal_id=\?\)/.test(step)), plan.join('\n'));
    }
  } finally { env.cleanup(); }
});
test('startup preserves the legacy choice when a meal has two pending appends', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const meal = await submitPhoto(deps, {
      clientOpId: 'legacy-append-choice', sourceUri: await writeFakePhoto(env.srcDir, 'legacy-choice.jpg'),
      captureSource: 'camera', width: 10, height: 10,
    });
    const record = (await findMealRecord(deps.db, meal.mealId))!;
    await deps.db.runAsync('UPDATE meals SET revision=2 WHERE id=?', [meal.mealId]);
    // Insert the valid row first, with a later timestamp. The two indexes encounter these in opposite orders.
    for (const [id, createdAt, baseRevision] of [
      ['valid-append', 20, 2],
      ['stale-append', 10, 1],
    ] as const) {
      const result = JSON.stringify({
        ...JSON.parse(VALID_RECOGNITION),
        append_review: { status: 'pending', baseRevision },
      });
      await deps.db.runAsync(`INSERT INTO ai_jobs
        (id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,created_at,updated_at)
        VALUES (?,?,'recognize_photo',?,?,'completed','fixture',?,?,?)`,
      [id, APPEND_PREFIX + id, meal.mealId, record.photo_id, result, createdAt, createdAt]);
    }
    await prepareStartupState(deps);
    const jobs = await deps.db.getAllAsync<{ id: string; review: string }>(
      "SELECT id,json_extract(result_json,'$.append_review.status') AS review FROM ai_jobs WHERE id IN ('valid-append','stale-append') ORDER BY id",
    );
    assert.deepEqual(jobs.map(job => [job.id, job.review]), [['stale-append', 'pending'], ['valid-append', 'accepted']]);
    assert.equal((await findMealRecord(deps.db, meal.mealId))?.revision, 3);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});
test('calendar dates are sorted and unique across the 04:00 boundary, excluding deleted and cancelled meals', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    // UTC 20:00 is 04:00 on the next local day with the test clock's +08:00 offset.
    const cutoff = Date.UTC(2026, 10, 19, 20);
    const photo = await writeFakePhoto(env.srcDir, 'calendar.jpg');
    for (const [operation, time] of [
      ['after', cutoff], ['before', cutoff - 1], ['after-duplicate', cutoff + 1],
      ['cancelled', cutoff + 86400000], ['deleted', cutoff + 2 * 86400000],
    ] as const) {
      env.clock.t = time;
      const meal = await submitPhoto(deps, {
        clientOpId: operation, sourceUri: photo, captureSource: 'camera', width: 10, height: 10,
      });
      if (operation === 'cancelled') await deps.db.runAsync("UPDATE meals SET status='cancelled' WHERE id=?", [meal.mealId]);
      if (operation === 'deleted') await deps.db.runAsync('UPDATE meals SET deleted_at=? WHERE id=?', [time, meal.mealId]);
    }
    assert.deepEqual(await listRecordDates(deps.db, '2026-11-19', '2026-11-22'), ['2026-11-19', '2026-11-20']);
    assert.deepEqual(await listRecordDates(deps.db, '2026-11-20', '2026-11-20'), ['2026-11-20']);
    assert.deepEqual(await listRecordDates(deps.db, '2026-11-21', '2026-11-22'), []);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});
test('meal day summary follows date edits, deletion and cloud restore without duplicate counts', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const photo = await writeFakePhoto(env.srcDir, 'meal-days.jpg');
    const meal = await submitPhoto(deps, { clientOpId: 'meal-days', sourceUri: photo, captureSource: 'camera', width: 1, height: 1 });
    await updateMealDate(deps.db, meal.mealId, { selectedDate: '2020-01-02', minDate: '2019-01-01', today: '2026-11-20', now: deps.now() });
    assert.deepEqual(await listRecordDates(deps.db, '0001-01-01', '2020-01-03'), ['2020-01-02']);
    await deps.db.runAsync('UPDATE meals SET deleted_at=1 WHERE id=?', [meal.mealId]);
    assert.deepEqual(await listRecordDates(deps.db, '0001-01-01', '2030-01-01'), []);
    await deps.db.runAsync('UPDATE meals SET deleted_at=NULL WHERE id=?', [meal.mealId]);
    assert.deepEqual(await listRecordDates(deps.db, '0001-01-01', '2030-01-01'), ['2020-01-02']);
    assert.equal((await deps.db.getFirstAsync<{ live_meals: number }>('SELECT live_meals FROM meal_days'))?.live_meals, 1);
    await deps.db.runAsync('DELETE FROM ai_jobs WHERE meal_id=?', [meal.mealId]);
    await deps.db.runAsync('DELETE FROM meal_photos WHERE meal_id=?', [meal.mealId]);
    await deps.db.runAsync('DELETE FROM meals WHERE id=?', [meal.mealId]);
    assert.equal(await deps.db.getFirstAsync('SELECT 1 FROM meal_days'), null);
  } finally { env.cleanup(); }
});
test('synchronous nested outer db call inside transaction rejects instead of deadlocking', { timeout: 2000 }, async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    await assert.rejects(
      () => deps.db.transaction(async () => {
        await deps.db.getFirstAsync('SELECT 1');
      }),
      /nested db access inside transaction/,
    );
    // Database remains usable after rejecting the nested transaction call.
    assert.equal((await deps.db.getFirstAsync<{ ok: number }>('SELECT 1 AS ok'))?.ok, 1);
  } finally { env.cleanup(); }
});
test('real SQLite: post-await nested outer db write rejects before queuing so neither tx nor outer write persists', { timeout: 3000 }, async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    let leakedTx: SqlExecutor | null = null;
    await assert.rejects(
      () => deps.db.transaction(async tx => {
        leakedTx = tx;
        await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('txn_tx_write','1')");
        await deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('txn_outer_write','2')");
      }),
      /nested db access inside transaction/,
    );
    // Neither the tx write nor the mis-queued outer write may persist in real SQLite.
    const rows = await deps.db.getAllAsync<{ key: string; value: string }>(
      "SELECT key,value FROM app_settings WHERE key IN ('txn_tx_write','txn_outer_write') ORDER BY key",
    );
    assert.deepEqual(rows, []);
    // Stale tx handle cannot touch the connection after rollback.
    await assert.rejects(
      () => leakedTx!.runAsync("INSERT INTO app_settings(key,value) VALUES('stale_tx','3')"),
      /transaction is no longer active/,
    );
    // Catch-block nested outer write after a failed tx statement is also rejected cleanly.
    await assert.rejects(
      () => deps.db.transaction(async tx => {
        try {
          await tx.runAsync('SELECT * FROM nonexistent_table_xyz');
        } catch {
          await deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('catch_outer_write','4')");
        }
      }),
      /nested db access inside transaction/,
    );
    assert.equal(
      await deps.db.getFirstAsync("SELECT 1 FROM app_settings WHERE key='catch_outer_write'"),
      null,
    );
  } finally { env.cleanup(); }
});
test('real SQLite: legitimate transaction waiting with queued independent reads and writes commits without false rollback', { timeout: 3000 }, async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let independentReadSettled = false;

    const txn = deps.db.transaction(async tx => {
      await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('legit_wait','step1')");
      // Schedule an unrelated microtask right before awaiting external gate to verify FIFO isolation.
      entered.resolve();
      await release.promise;
      await tx.runAsync("UPDATE app_settings SET value='step2' WHERE key='legit_wait'");
    });

    await entered.promise;
    const independent = createDatabaseScope(deps.db);
    const independentRead = independent
      .getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='legit_wait'")
      .then(row => { independentReadSettled = true; return row; });
    const independentWrite = independent.runAsync(
      "INSERT INTO app_settings(key,value) VALUES('independent_after','ok')",
    );

    // Hold the legitimate transaction open while independent requests wait in the queue.
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(independentReadSettled, false);

    release.resolve();
    await txn;
    const readRow = await independentRead;
    await independentWrite;

    assert.equal(readRow?.value, 'step2');
    const afterRow = await deps.db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_settings WHERE key='independent_after'",
    );
    assert.equal(afterRow?.value, 'ok');
  } finally { env.cleanup(); }
});
test('real SQLite: scoped handle blocks closure outer db writes after Promise.all and async helper without hanging or leaking writes', { timeout: 4000 }, async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const flowA = createDatabaseScope(deps.db);
    const flowB = createDatabaseScope(deps.db);
    const writeOuter = (key: string) => flowA.runAsync("INSERT INTO app_settings(key,value) VALUES(?,'leaked')", [key]);
    const asyncHelper = async (tx: SqlExecutor) => {
      const row = await tx.getFirstAsync<{ v: number }>('SELECT 1 AS v');
      return row?.v ?? 0;
    };

    // 1a. Promise.all + awaiting closure write -> transaction fails & rolls back, independent query finishes.
    const txnPromiseAll = flowA.transaction(async tx => {
      await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('pa_tx','1')");
      await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
      await writeOuter('pa_outer');
    });
    const indepAfterPa = flowB.getFirstAsync<{ ok: number }>('SELECT 42 AS ok');
    await assert.rejects(() => txnPromiseAll, /nested db access inside transaction/);
    assert.equal((await indepAfterPa)?.ok, 42);
    assert.deepEqual(
      await flowB.getAllAsync("SELECT key FROM app_settings WHERE key IN ('pa_tx','pa_outer')"),
      [],
    );

    // 1b. Promise.all + triggering closure write then throwing -> neither tx write nor outer write persists.
    let outerPaPromise: Promise<unknown> | null = null;
    await assert.rejects(
      () => flowA.transaction(async tx => {
        await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('pa_throw_tx','1')");
        await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
        outerPaPromise = writeOuter('pa_throw_outer');
        throw new Error('abort-after-promise-all');
      }),
      /abort-after-promise-all/,
    );
    await assert.rejects(() => outerPaPromise!, /nested db access inside transaction/);
    assert.deepEqual(
      await flowB.getAllAsync("SELECT key FROM app_settings WHERE key IN ('pa_throw_tx','pa_throw_outer')"),
      [],
    );

    // 2a. Async helper + awaiting closure write -> transaction fails & rolls back, independent query finishes.
    const txnHelper = flowA.transaction(async tx => {
      await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('helper_tx','1')");
      await asyncHelper(tx);
      await writeOuter('helper_outer');
    });
    const indepAfterHelper = deps.db.getFirstAsync<{ ok: number }>('SELECT 99 AS ok');
    await assert.rejects(() => txnHelper, /nested db access inside transaction/);
    assert.equal((await indepAfterHelper)?.ok, 99);
    assert.deepEqual(
      await flowB.getAllAsync("SELECT key FROM app_settings WHERE key IN ('helper_tx','helper_outer')"),
      [],
    );

    // 2b. Async helper + triggering closure write then throwing -> neither tx write nor outer write persists.
    let outerHelperPromise: Promise<unknown> | null = null;
    await assert.rejects(
      () => flowA.transaction(async tx => {
        await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('helper_throw_tx','1')");
        await asyncHelper(tx);
        outerHelperPromise = writeOuter('helper_throw_outer');
        throw new Error('abort-after-helper');
      }),
      /abort-after-helper/,
    );
    await assert.rejects(() => outerHelperPromise!, /nested db access inside transaction/);
    assert.deepEqual(
      await flowB.getAllAsync("SELECT key FROM app_settings WHERE key IN ('helper_throw_tx','helper_throw_outer')"),
      [],
    );

    // 3. Legitimate paused scoped transaction allows an independent business scope to queue cleanly.
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let flowBSettled = false;
    const legitTxn = flowA.transaction(async tx => {
      await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('scoped_legit','v1')");
      await asyncHelper(tx);
      entered.resolve();
      await release.promise;
      await tx.runAsync("UPDATE app_settings SET value='v2' WHERE key='scoped_legit'");
    });
    await entered.promise;
    const queuedRead = flowB
      .getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='scoped_legit'")
      .then(row => { flowBSettled = true; return row; });
    const queuedWrite = flowB.runAsync("INSERT INTO app_settings(key,value) VALUES('scoped_indep','done')");
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(flowBSettled, false);
    release.resolve();
    await legitTxn;
    assert.equal((await queuedRead)?.value, 'v2');
    await queuedWrite;
    assert.equal(
      (await flowB.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='scoped_indep'"))?.value,
      'done',
    );
  } finally { env.cleanup(); }
});
test('real SQLite business entries queue root writes behind an independent derived read transaction', { timeout: 4000 }, async () => {
  const env = await makeEnv();
  const lease = new DatasetLease();
  const release = Promise.withResolvers<void>();
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(baseDb, () => { notifyCount += 1; });
    const reader = createDatabaseScope(baseDb);
    const entered = Promise.withResolvers<void>();
    const recipeCatalog = {
      list: async () => ({ value: { catalog_version: 'release-1', recipes: [] }, cached: false }),
      peek: () => undefined,
    } as unknown as RemoteRecipeCatalog;
    const visionGateway = createVisionGateway(() => 'account', async () => ({
      state: 'succeeded',
      result: { content: '{"reply":"独立读事务后的推荐","recommendations":[]}' },
    }));
    const deps = { ...env.deps, db: appDb, recipeCatalog, visionGateway };
    const read = reader.readTransaction(async tx => {
      await tx.getFirstAsync('SELECT 1');
      entered.resolve();
      await release.promise;
    });
    await entered.promise;
    const health = skipHealthOnboarding(appDb);
    const recipe = askRecipeAssistant(deps, [], '晚餐');
    let rootReadSettled = false;
    const rootRead = createDatabaseScope(appDb).getFirstAsync<{ ok: number }>('SELECT 42 AS ok')
      .then(row => { rootReadSettled = true; return row; });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(rootReadSettled, false);
    release.resolve();
    await read;
    await health;
    assert.equal((await recipe).kind, 'ok');
    assert.equal((await rootRead)?.ok, 42);
    assert.equal(
      (await appDb.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='health_onboarding_seen'"))?.value,
      '1',
    );
    assert.equal(await appDb.getAllAsync('SELECT id FROM recipe_ai_requests').then(rows => rows.length), 1);
    assert.equal(notifyCount, 3, '健康引导一次提交，食谱授权与结果各一次提交');
  } finally {
    release.resolve();
    await lease.close().catch(() => undefined);
    env.cleanup();
  }
});
for (const rollback of [false, true]) for (const holdMs of [120, 575]) {
  test(`real SQLite business entries queue root writes behind a derived write transaction (${rollback ? 'rollback' : 'commit'}, ${holdMs}ms)`, { timeout: 6000 }, async () => {
    const env = await makeEnv();
    const lease = new DatasetLease();
    const release = Promise.withResolvers<void>();
    let held: Promise<void> | undefined;
    let health: Promise<void> | undefined;
    let recipe: ReturnType<typeof askRecipeAssistant> | undefined;
    let mealType: Promise<void> | undefined;
    let mealTypeRead: ReturnType<typeof findMealRecord> | undefined;
    let weight: Promise<void> | undefined;
    try {
      const meal = await submitPhoto(env.deps, {
        clientOpId: `root-write-${rollback}-${holdMs}`, sourceUri: await writeFakePhoto(env.srcDir, `root-write-${rollback}-${holdMs}.jpg`),
        captureSource: 'camera', width: 1, height: 1,
      });
      await env.deps.db.runAsync("UPDATE meals SET meal_type='早餐' WHERE id=?", [meal.mealId]);
      const baseDb = guardDatabaseWithLease(env.deps.db, lease);
      let notifyCount = 0;
      const appDb = instrumentCloudSyncWrites(baseDb, () => { notifyCount += 1; });
      const writer = createDatabaseScope(baseDb);
      const entered = Promise.withResolvers<void>();
      let postCount = 0;
      const recipeCatalog = {
        list: async () => ({ value: { catalog_version: 'release-1', recipes: [] }, cached: false }),
        peek: () => undefined,
      } as unknown as RemoteRecipeCatalog;
      const visionGateway = createVisionGateway(() => 'account', async () => {
        postCount += 1;
        assert.equal(
          (await appDb.getFirstAsync<{ outcome: string }>('SELECT outcome FROM recipe_ai_requests'))?.outcome,
          'authorized',
          '授权必须先于 POST 落库',
        );
        return { state: 'succeeded', result: { content: '{"reply":"独立写事务后的推荐","recommendations":[]}' } };
      });
      const deps = { ...env.deps, db: appDb, recipeCatalog, visionGateway };
      const editing = createMealEditing({ db: appDb, now: deps.now, tzOffsetMin: deps.tzOffsetMin });
      held = writer.transaction(async tx => {
        await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('held_derived_write','1')");
        entered.resolve();
        await release.promise;
        if (rollback) throw new Error('independent-transaction-rollback');
      });
      await entered.promise;
      health = skipHealthOnboarding(appDb);
      recipe = askRecipeAssistant(deps, [], '晚餐');
      mealType = editing.updateType({ mealId: meal.mealId, slot: '晚餐' });
      mealTypeRead = editing.readRecord(meal.mealId);
      weight = saveWeightEntry(createDatabaseScope(appDb), { id: `weight-${rollback}-${holdMs}`, measuredAt: 2000, weightKg: 68.5, now: 2000 });
      const early = await Promise.race([
        health.then(() => 'health', () => 'health'),
        recipe.then(() => 'recipe', () => 'recipe'),
        mealType.then(() => 'mealType', () => 'mealType'),
        weight.then(() => 'weight', () => 'weight'),
        new Promise<string>(resolve => setImmediate(() => resolve('queued'))),
      ]);
      assert.equal(early, 'queued', '独立业务写入必须等待，不能在持有中的派生写事务内误执行或被拒绝');
      await new Promise(resolve => setTimeout(resolve, holdMs));
      release.resolve();
      if (rollback) await assert.rejects(() => held!, /independent-transaction-rollback/);
      else await held;
      await Promise.all([health, mealType, weight]);
      assert.equal((await recipe).kind, 'ok');
      assert.equal(postCount, 1);
      assert.equal(
        (await appDb.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='health_onboarding_seen'"))?.value,
        '1',
      );
      assert.equal(await appDb.getAllAsync('SELECT id FROM recipe_ai_requests').then(rows => rows.length), 1);
      assert.equal((await appDb.getFirstAsync<{ meal_type: string }>('SELECT meal_type FROM meals WHERE id=?', [meal.mealId]))?.meal_type, '晚餐');
      assert.equal((await mealTypeRead)?.meal_type, '晚餐', '保存后排入同一队列的查询不得越过餐次写入');
      assert.equal((await appDb.getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM weight_entries WHERE id=?', [`weight-${rollback}-${holdMs}`]))?.weight_kg, 68.5);
      assert.equal(
        await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='held_derived_write'") !== null,
        !rollback,
      );
      assert.equal(notifyCount, 5, '健康引导、食谱授权与结果、餐次和体重各通知一次；回滚事务不通知');
    } finally {
      release.resolve();
      await Promise.allSettled([held, health, recipe, mealType, mealTypeRead, weight].filter(promise => promise !== undefined));
      await lease.close().catch(() => undefined);
      env.cleanup();
    }
  });
}
test('real SQLite AppRouter GeneralSettingsScreen cache entries wait for independent transactions', { timeout: 6000 }, async () => {
  const env = await makeEnv();
  const lease = new DatasetLease();
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    let notifyCount = 0;
    let queryStarted: (() => void) | null = null;
    const observe = (scope: SqlDatabase): SqlDatabase => registerDatabaseScope({
      ...scope,
      getAllAsync: async <T>(sql: string, params?: SqlValue[]) => {
        if (sql.includes('FROM meal_photos')) queryStarted?.();
        return scope.getAllAsync<T>(sql, params);
      },
    }, () => observe(createDatabaseScope(scope)));
    const appDb = observe(instrumentCloudSyncWrites(baseDb, () => { notifyCount += 1; }));
    const deps = { db: appDb, files: env.deps.files };
    const source = await writeFakePhoto(env.srcDir, 'settings-cache-source.jpg');
    const referenced = 'photos/tmp/settings-cache-referenced.jpg';
    const thumbnail = 'photos/tmp/settings-cache-referenced.thumb.jpg';
    const orphan = 'photos/tmp/settings-cache-orphan.jpg';
    await env.deps.files.copyIn(source, referenced);
    await env.deps.files.copyIn(source, thumbnail);
    const now = env.clock.t;
    await baseDb.runAsync(
      `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
       VALUES('settings-cache-meal','settings-cache-op',?,480,'2026-10-26','completed',1,?,?)`,
      [now, now, now],
    );
    await baseDb.runAsync(
      `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
       VALUES('settings-cache-photo','settings-cache-meal',?,?,?,'camera','local_saved',?)`,
      [referenced, '0'.repeat(64), await env.deps.files.size(referenced), now],
    );
    let sequence = 0;
    for (const method of ['readTransaction', 'transaction'] as const) for (const rollback of [false, true]) {
      const runWhileHeld = async <T>(work: () => Promise<T>): Promise<T> => {
        sequence += 1;
        const key = `settings_cache_held_${sequence}`;
        const scope = createDatabaseScope(baseDb);
        const entered = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const held = method === 'readTransaction'
          ? scope.readTransaction(async tx => {
            await tx.getFirstAsync('SELECT 1');
            entered.resolve();
            await release.promise;
            if (rollback) throw new Error('settings-cache-held-rollback');
          })
          : scope.transaction(async tx => {
            await tx.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [key, 'held']);
            entered.resolve();
            await release.promise;
            if (rollback) throw new Error('settings-cache-held-rollback');
          });
        let operation: Promise<T> | undefined;
        const querying = Promise.withResolvers<void>();
        queryStarted = () => querying.resolve();
        try {
          await entered.promise;
          let settled = false;
          operation = work().then(value => { settled = true; return value; }, error => { settled = true; throw error; });
          await querying.promise;
          await new Promise<void>(resolve => setImmediate(resolve));
          assert.equal(settled, false, `${method} rollback=${rollback} 期间首次调用必须等待`);
          release.resolve();
          if (rollback) await assert.rejects(held, /settings-cache-held-rollback/);
          else await held;
          if (method === 'transaction') {
            assert.equal(await baseDb.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [key]) !== null, !rollback);
          }
          return await operation;
        } finally {
          queryStarted = null;
          release.resolve();
          await Promise.allSettled([held, operation].filter(promise => promise !== undefined));
        }
      };

      await env.deps.files.copyIn(source, orphan);
      const expectedBytes = await env.deps.files.size(orphan);
      assert.equal(await runWhileHeld(() => cacheSize(deps)), expectedBytes, '只统计孤立临时文件，不计被引用主图和缩略图');
      await runWhileHeld(() => clearCache(deps));
      assert.equal(await env.deps.files.exists(orphan), false);
      assert.equal(await env.deps.files.exists(referenced), true);
      assert.equal(await env.deps.files.exists(thumbnail), true);
      await clearCache(deps);
      assert.equal(await cacheSize(deps), 0, '重复清理保持幂等');
    }
    assert.equal(notifyCount, 0, '缓存统计与清理不产生业务写入通知');
  } finally {
    await lease.close().catch(() => undefined);
    env.cleanup();
  }
});

test('real SQLite business entry: CloudSyncController closes its scope while preserving DatasetLease, write notifications, and concurrent queuing', { timeout: 6000 }, async () => {
  const env = await makeEnv();
  const lease = new DatasetLease();
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    const identity = { ownerUserId: 'user-scope-sync', datasetId: 'ds-scope-sync', deviceId: 'dev-scope-sync' };
    await initializeSyncState(baseDb, identity, 1000);
    await baseDb.runAsync(
      "UPDATE sync_state SET privacy_version=?,consented_at=1000,bootstrap_complete=1,generation=1,cursor=0,last_status='idle' WHERE id=1",
      [HEALTH_SYNC_CONSENT_VERSION],
    );

    let activeHook: ((scope: SqlDatabase, tx: SqlExecutor, runOriginal: () => Promise<void>) => Promise<void>) | null = null;
    const derivedScopes: SqlDatabase[] = [];
    const wrapScope = (scope: SqlDatabase): SqlDatabase => {
      const observed: SqlDatabase = {
        ...scope,
        transaction: (task) => scope.transaction(tx => (
          activeHook ? activeHook(observed, tx, () => task(tx)) : task(tx)
        )),
      };
      return registerDatabaseScope(observed, () => observed);
    };
    const observedRoot = registerDatabaseScope({ ...baseDb }, () => {
      const wrapped = wrapScope(createDatabaseScope(baseDb));
      derivedScopes.push(wrapped);
      return wrapped;
    });

    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(observedRoot, () => { notifyCount += 1; });

    const pullWeightChange = {
      cursor: 1,
      entity_type: 'weight_entry',
      entity_id: 'w-sync-scope-1',
      revision: 1,
      deleted: false,
      payload: {
        schema_version: 1,
        weight: {
          id: 'w-sync-scope-1', measured_at: 2000, weight_kg: 68.5, source: 'manual',
          created_at: 2000, updated_at: 2000, deleted_at: null,
        },
      },
    };
    let inPull = false;
    const controller = new CloudSyncController({
      db: observedRoot,
      ownerUserId: identity.ownerUserId,
      datasetId: identity.datasetId,
      ownerCurrent: () => true,
      newId: randomUUID,
      now: () => env.clock.t,
      deferAutomaticStart: true,
      authorized: async (path) => {
        if (path === '/v1/sync/pull') {
          inPull = true;
          return { generation: 1, changes: [pullWeightChange], next_cursor: 1, has_more: false };
        }
        throw new Error(`unexpected sync path: ${path}`);
      },
    });
    // CloudSyncController must derive dedicated scopes from root (sync flight, status, diagnostic).
    assert.ok(derivedScopes.length >= 3);

    const asyncHelper = async (tx: SqlExecutor) => {
      const row = await tx.getFirstAsync<{ kg: number }>('SELECT weight_kg AS kg FROM weight_entries WHERE id=?', ['w-sync-scope-1']);
      return row?.kg ?? 0;
    };
    const callRequireState = () => (controller as unknown as { requireState: () => Promise<unknown> }).requireState();

    // 1a. Cross-Promise.all + awaiting outer mis-write inside real CloudSyncController pull transaction.
    let nestedErrorA: unknown = null;
    let requireStateError: unknown = null;
    let statusDuringPa: Promise<{ phase: string }> | null = null;
    let appReadDuringPa: Promise<{ ok: number } | null> | null = null;
    activeHook = async (scope, tx, runOriginal) => {
      await runOriginal();
      if (!inPull) return;
      inPull = false;
      await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
      statusDuringPa = controller.getStatus();
      appReadDuringPa = appDb.getFirstAsync<{ ok: number }>('SELECT 7 AS ok');
      await callRequireState().catch(err => { requireStateError = err; });
      try {
        await scope.runAsync("INSERT INTO app_settings(key,value) VALUES('sync_pa_outer','leaked')");
      } catch (err) {
        nestedErrorA = err;
        throw err;
      }
    };
    await controller.runNow();
    assert.match(String(nestedErrorA), /nested db access inside transaction/);
    assert.match(String(requireStateError), /nested db access inside transaction/);
    assert.ok(await statusDuringPa!);
    await assert.rejects(() => appReadDuringPa!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync('SELECT 1 FROM weight_entries WHERE id=?', ['w-sync-scope-1']), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='sync_pa_outer'"), null);
    assert.equal((await appDb.getFirstAsync<{ cursor: number }>('SELECT cursor FROM sync_state WHERE id=1'))?.cursor, 0);

    // 1b. Cross-Promise.all + triggering outer mis-write then throwing -> rollback with zero residual write.
    let firedOuterPa: Promise<unknown> | null = null;
    activeHook = async (scope, tx, runOriginal) => {
      await runOriginal();
      if (!inPull) return;
      inPull = false;
      await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
      firedOuterPa = scope.runAsync("INSERT INTO app_settings(key,value) VALUES('sync_pa_throw_outer','leaked')");
      throw new Error('sync-pa-abort');
    };
    await controller.runNow();
    await assert.rejects(() => firedOuterPa!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync('SELECT 1 FROM weight_entries WHERE id=?', ['w-sync-scope-1']), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='sync_pa_throw_outer'"), null);

    // 2a. Cross-async-helper + awaiting outer mis-write -> explicit rejection, rollback, independent reads finish.
    let nestedErrorHelper: unknown = null;
    let appReadDuringHelper: Promise<{ ok: number } | null> | null = null;
    activeHook = async (scope, tx, runOriginal) => {
      await runOriginal();
      if (!inPull) return;
      inPull = false;
      assert.equal(await asyncHelper(tx), 68.5);
      appReadDuringHelper = appDb.getFirstAsync<{ ok: number }>('SELECT 8 AS ok');
      try {
        await scope.runAsync("INSERT INTO app_settings(key,value) VALUES('sync_helper_outer','leaked')");
      } catch (err) {
        nestedErrorHelper = err;
        throw err;
      }
    };
    await controller.runNow();
    assert.match(String(nestedErrorHelper), /nested db access inside transaction/);
    await assert.rejects(() => appReadDuringHelper!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync('SELECT 1 FROM weight_entries WHERE id=?', ['w-sync-scope-1']), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='sync_helper_outer'"), null);

    // 2b. Cross-async-helper + triggering outer mis-write then throwing -> rollback with zero residual write.
    let firedOuterHelper: Promise<unknown> | null = null;
    activeHook = async (scope, tx, runOriginal) => {
      await runOriginal();
      if (!inPull) return;
      inPull = false;
      assert.equal(await asyncHelper(tx), 68.5);
      firedOuterHelper = scope.runAsync("INSERT INTO app_settings(key,value) VALUES('sync_helper_throw_outer','leaked')");
      throw new Error('sync-helper-abort');
    };
    await controller.runNow();
    await assert.rejects(() => firedOuterHelper!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync('SELECT 1 FROM weight_entries WHERE id=?', ['w-sync-scope-1']), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='sync_helper_throw_outer'"), null);

    // Sync writes & failed transactions must never trigger AppDeps write notification.
    assert.equal(notifyCount, 0);

    // 3. Legitimate paused CloudSyncController pull transaction lets independent status/read/write queue and see committed data.
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let queuedReadSettled = false;
    activeHook = async (_scope, tx, runOriginal) => {
      await runOriginal();
      if (!inPull) return;
      inPull = false;
      assert.equal(await asyncHelper(tx), 68.5);
      entered.resolve();
      await release.promise;
    };
    const syncRun = controller.runNow();
    await entered.promise;
    const queuedStatus = controller.getStatus();
    const queuedRead = createDatabaseScope(appDb)
      .getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM weight_entries WHERE id=?', ['w-sync-scope-1'])
      .then(row => { queuedReadSettled = true; return row; });
    const queuedWrite = createDatabaseScope(appDb).runAsync("INSERT INTO app_settings(key,value) VALUES('sync_indep_write','ok')");
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(queuedReadSettled, false);
    release.resolve();
    await syncRun;
    assert.equal((await queuedStatus).phase, 'syncing');
    assert.equal((await controller.getStatus()).phase, 'idle');
    assert.equal((await queuedRead)?.weight_kg, 68.5);
    await queuedWrite;
    assert.equal(notifyCount, 1);
    assert.equal(
      (await appDb.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='sync_indep_write'"))?.value,
      'ok',
    );

    // 4. DatasetLease remains enforced on both sync and AppDeps derived scopes after close().
    await controller.close();
    await lease.close();
    await assert.rejects(() => controller.getStatus(), /数据集已关闭/);
    await assert.rejects(() => appDb.getFirstAsync('SELECT 1'), /数据集已关闭/);
  } finally {
    await lease.close().catch(() => undefined);
    env.cleanup();
  }
});
test('real SQLite business entries: AppDeps (saveHealthProfile, clearAllData) and MealPhotoCloud.restore close scopes and preserve notifications', { timeout: 6000 }, async () => {
  const env = await makeEnv();
  const lease = new DatasetLease();
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    let activeHook: ((scope: SqlDatabase, tx: SqlExecutor, runOriginal: () => Promise<void>) => Promise<void>) | null = null;
    const derivedScopes: SqlDatabase[] = [];
    const wrapScope = (scope: SqlDatabase): SqlDatabase => {
      const observed: SqlDatabase = {
        ...scope,
        transaction: (task) => scope.transaction(tx => (
          activeHook ? activeHook(observed, tx, () => task(tx)) : task(tx)
        )),
      };
      return registerDatabaseScope(observed, () => observed);
    };
    const observedRoot = registerDatabaseScope({ ...baseDb }, () => {
      const wrapped = wrapScope(createDatabaseScope(baseDb));
      derivedScopes.push(wrapped);
      return wrapped;
    });

    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(observedRoot, () => { notifyCount += 1; });
    const rawDeps = { ...env.deps, db: appDb };
    const appDeps = rawDeps;
    let capturedDb: SqlDatabase;
    capturedDb = rawDeps.db;
    const independentDb = createDatabaseScope(appDb);
    const sampleInput = {
      sex: 'male' as const, age: 30, heightCm: 175, weightKg: 70, activity: 'moderate' as const,
      goal: 'maintain' as const, healthScope: 'general' as const,
    };
    const asyncHelper = async (tx: SqlExecutor) => tx.getFirstAsync<{ revision: number }>("SELECT revision FROM health_profiles WHERE id='local'");

    // 1. saveHealthProfile (AppDeps.db): a root alias captured before scope derivation cannot await a mis-write after Promise.all.
    const beforeScopes = derivedScopes.length;
    activeHook = async (_scope, tx, runOriginal) => {
      await runOriginal();
      await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
      await capturedDb.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_pa_outer','leaked')");
    };
    const failedSave = saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t);
    const indepDash = loadDashboard(appDb, env.clock.t, env.deps.tzOffsetMin());
    await assert.rejects(() => failedSave, /nested db access inside transaction/);
    assert.ok(derivedScopes.length > beforeScopes);
    assert.ok(await indepDash);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_pa_outer'"), null);
    assert.equal(notifyCount, 0);

    // 2. The same captured root alias is rejected when the write is started before the business transaction throws.
    let leakedProfileWrite: Promise<unknown> | null = null;
    activeHook = async (_scope, tx, runOriginal) => {
      await runOriginal();
      assert.equal((await asyncHelper(tx))?.revision, 1);
      leakedProfileWrite = capturedDb.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_helper_outer','leaked')");
      throw new Error('profile-abort');
    };
    await assert.rejects(() => saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t), /profile-abort/);
    await assert.rejects(() => leakedProfileWrite!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_helper_outer'"), null);
    assert.equal(notifyCount, 0);

    activeHook = async (_scope, tx, runOriginal) => {
      await runOriginal();
      assert.equal((await asyncHelper(tx))?.revision, 1);
      await capturedDb.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_helper_wait','leaked')");
    };
    const failedHelperWait = saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t);
    const independentAfterHelperWait = independentDb.getFirstAsync<{ ok: number }>('SELECT 6 AS ok');
    await assert.rejects(() => failedHelperWait, /nested db access inside transaction/);
    assert.equal((await independentAfterHelperWait)?.ok, 6);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_helper_wait'"), null);
    assert.equal(notifyCount, 0);

    // 2b. INSERT … RETURNING through a query method is still a write and must not survive rollback.
    let leakedReturningWrite: Promise<unknown> | null = null;
    activeHook = async (_scope, tx, runOriginal) => {
      await runOriginal();
      await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
      leakedReturningWrite = capturedDb.getFirstAsync(
        "-- captured root alias\nINSERT INTO app_settings(key,value) VALUES('profile_returning_outer','leaked') RETURNING key",
      );
      throw new Error('profile-returning-abort');
    };
    await assert.rejects(() => saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t), /profile-returning-abort/);
    await assert.rejects(() => leakedReturningWrite!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_returning_outer'"), null);
    assert.equal(notifyCount, 0);

    activeHook = async (_scope, tx, runOriginal) => {
      await runOriginal();
      await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
      await capturedDb.getFirstAsync(
        "/* captured root alias */\nINSERT INTO app_settings(key,value) VALUES('profile_returning_wait','leaked') RETURNING key",
      );
    };
    const failedReturningSave = saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t);
    const independentAfterReturning = independentDb.getFirstAsync<{ ok: number }>('SELECT 7 AS ok');
    await assert.rejects(() => failedReturningSave, /nested db access inside transaction/);
    assert.equal((await independentAfterReturning)?.ok, 7);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_returning_wait'"), null);
    assert.equal(notifyCount, 0);

    // 2c. WITH … INSERT … RETURNING is a write through either query method, whether awaited or fired before abort.
    for (const [method, awaited, key] of [
      ['getFirstAsync', false, 'profile_with_first_throw'],
      ['getAllAsync', false, 'profile_with_all_throw'],
      ['getFirstAsync', true, 'profile_with_first_wait'],
      ['getAllAsync', true, 'profile_with_all_wait'],
    ] as const) {
      let leakedWithWrite: Promise<unknown> | null = null;
      activeHook = async (_scope, tx, runOriginal) => {
        await runOriginal();
        await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
        const sql = `/* captured root alias */\nWITH preselect AS (SELECT 'leaked' AS value)
          INSERT INTO app_settings(key,value) SELECT '${key}',value FROM preselect RETURNING key`;
        leakedWithWrite = method === 'getFirstAsync' ? capturedDb.getFirstAsync(sql) : capturedDb.getAllAsync(sql);
        if (awaited) await leakedWithWrite;
        throw new Error('profile-with-abort');
      };
      const failedWithSave = saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t);
      const independentAfterWith = independentDb.getFirstAsync<{ ok: number }>('SELECT 9 AS ok');
      await assert.rejects(() => failedWithSave, awaited ? /nested db access inside transaction/ : /profile-with-abort/);
      await assert.rejects(() => leakedWithWrite!, /nested db access inside transaction/);
      assert.equal((await independentAfterWith)?.ok, 9);
      assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
      assert.equal(await appDb.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [key]), null);
      assert.equal(notifyCount, 0);
    }

    // 2d. Crossing a real timer turn or RN's microtask setImmediate must not detach callback ownership.
    for (const reactNativeMicrotask of [false, true]) {
      const originalSetImmediate = globalThis.setImmediate;
      if (reactNativeMicrotask) {
        globalThis.setImmediate = ((callback: () => void) => {
          void Promise.resolve().then(callback);
          return 0;
        }) as unknown as typeof setImmediate;
      }
      try {
        for (const method of ['getFirstAsync', 'getAllAsync'] as const) for (const awaited of [false, true]) {
          const key = `profile_cross_${reactNativeMicrotask ? 'rn' : 'timer'}_${method}_${awaited}`;
          let leakedCrossTurn: Promise<unknown> | null = null;
          activeHook = async (_scope, tx, runOriginal) => {
            await runOriginal();
            await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
            await new Promise<void>(resolve => {
              if (reactNativeMicrotask) setImmediate(resolve);
              else setTimeout(resolve, 30);
            });
            assert.equal((await asyncHelper(tx))?.revision, 1);
            const sql = `WITH preselect AS (SELECT 'leaked' AS value)
              INSERT INTO app_settings(key,value) SELECT '${key}',value FROM preselect RETURNING key`;
            leakedCrossTurn = method === 'getFirstAsync' ? capturedDb.getFirstAsync(sql) : capturedDb.getAllAsync(sql);
            if (awaited) await leakedCrossTurn;
            throw new Error('profile-cross-turn-abort');
          };
          const failedCrossTurn = saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t);
          await assert.rejects(() => failedCrossTurn, awaited ? /nested db access inside transaction/ : /profile-cross-turn-abort/);
          await assert.rejects(() => leakedCrossTurn!, /nested db access inside transaction/);
          assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
          assert.equal(await appDb.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [key]), null);
          assert.equal(notifyCount, 0);
        }
      } finally {
        globalThis.setImmediate = originalSetImmediate;
      }
    }

    // 2e. A root SELECT awaited by the callback is rejected by the database, never released by a test timeout.
    for (const method of ['getFirstAsync', 'getAllAsync'] as const) {
      let leakedSelect: Promise<unknown> | null = null;
      activeHook = async (_scope, _tx, runOriginal) => {
        await runOriginal();
        leakedSelect = method === 'getFirstAsync'
          ? capturedDb.getFirstAsync('SELECT 1 AS ok')
          : capturedDb.getAllAsync('SELECT 1 AS ok');
        await leakedSelect;
      };
      const failedSelect = saveHealthProfile(rawDeps.db, sampleInput, null, env.clock.t);
      const independentRead = createDatabaseScope(baseDb).getFirstAsync<{ ok: number }>('SELECT 11 AS ok');
      const independentWrite = createDatabaseScope(baseDb).runAsync("INSERT INTO app_settings(key,value) VALUES(?,'ok')", [`profile_select_independent_${method}`]);
      await assert.rejects(() => failedSelect, /nested db access inside transaction/);
      await assert.rejects(() => leakedSelect!, /nested db access inside transaction/);
      assert.equal((await independentRead)?.ok, 11);
      await independentWrite;
      assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
      assert.equal(notifyCount, 0);
    }

    // 3. Legitimate saveHealthProfile paused mid-transaction lets loadPlanningState queue and observe committed revision + 1 notification.
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let planningSettled = false;
    let withReadSettled = false;
    activeHook = async (_scope, tx, runOriginal) => {
      await runOriginal();
      assert.equal((await asyncHelper(tx))?.revision, 1);
      const selected = await tx.getFirstAsync<{ revision: number }>(`WITH current AS (
        SELECT revision FROM health_profiles WHERE id='local'
      ) SELECT revision FROM current`);
      assert.equal(selected?.revision, 1, '普通 WITH … SELECT 仍是合法只读');
      await tx.getFirstAsync(`WITH changed(key,value) AS (SELECT 'profile_with_tx','committed')
        INSERT INTO app_settings(key,value) SELECT key,value FROM changed RETURNING key`);
      entered.resolve();
      await release.promise;
    };
    const commitSave = saveHealthProfile(appDb, sampleInput, null, env.clock.t);
    await entered.promise;
    const queuedPlan = loadPlanningState(appDb, env.clock.t).then(state => { planningSettled = true; return state; });
    const queuedWithRead = independentDb.getFirstAsync<{ value: string }>("WITH waiting AS (SELECT 'queued' AS value) SELECT value FROM waiting")
      .then(row => { withReadSettled = true; return row; });
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(planningSettled, false);
    assert.equal(withReadSettled, false);
    release.resolve();
    await commitSave;
    assert.equal((await queuedPlan).profile?.revision, 1);
    assert.equal((await queuedWithRead)?.value, 'queued');
    assert.equal((await appDb.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='profile_with_tx'"))?.value, 'committed');
    assert.equal(notifyCount, 1);

    // 4. MealPhotoCloud.restore: per-download scope rejects post-async-helper mis-write and rolls back status; legitimate restore commits.
    activeHook = null;
    await initializeSyncState(baseDb, { ownerUserId: 'u-photo', datasetId: 'd-photo', deviceId: 'dev-photo' }, 1000);
    await baseDb.runAsync("UPDATE sync_state SET bootstrap_complete=1,generation=1,last_status='idle' WHERE id=1");
    const photoBytes = Buffer.from('fake-jpeg-bytes-for-restore-scope-test');
    const photoSha = createHash('sha256').update(photoBytes).digest('hex');
    const photoId = randomUUID();
    const mealId = randomUUID();
    await baseDb.runAsync(
      `INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
       VALUES(?,?,?,?,?,'completed',1,?,?)`,
      [mealId, 'op-photo-scope', 1000, 480, '2026-11-20', 1000, 1000],
    );
    await baseDb.runAsync(
      `INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
       VALUES(?,?,?,?,?,'camera','missing',?)`,
      [photoId, mealId, `photos/${photoId}.jpg`, photoSha, photoBytes.length, 1000],
    );
    const cloud = new MealPhotoCloud({
      db: observedRoot,
      files: env.deps.files,
      now: env.deps.now,
      ownerCurrent: () => true,
      authorized: async () => ({
        offset: photoBytes.length,
        data: photoBytes.toString('base64'),
        sha256: photoSha,
        byte_size: photoBytes.length,
      }),
    });
    let photoNestedErr: unknown = null;
    activeHook = async (scope, tx, runOriginal) => {
      await runOriginal();
      await tx.getFirstAsync('SELECT status FROM meal_photos WHERE id=?', [photoId]);
      await Promise.all([tx.getFirstAsync('SELECT 1')]);
      try {
        await scope.runAsync("INSERT INTO app_settings(key,value) VALUES('photo_outer_leak','1')");
      } catch (err) {
        photoNestedErr = err;
        throw err;
      }
    };
    const restoreFailed = await cloud.restore(photoId);
    assert.equal(restoreFailed, false);
    assert.match(String(photoNestedErr), /nested db access inside transaction/);
    assert.equal(
      (await appDb.getFirstAsync<{ status: string }>('SELECT status FROM meal_photos WHERE id=?', [photoId]))?.status,
      'missing',
    );
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='photo_outer_leak'"), null);

    // Legitimate restore commits and independent read sees 'local_saved'.
    activeHook = null;
    assert.equal(await cloud.restore(photoId), true);
    assert.equal(
      (await appDb.getFirstAsync<{ status: string }>('SELECT status FROM meal_photos WHERE id=?', [photoId]))?.status,
      'local_saved',
    );
    await cloud.close();

    // 5. clearAllData (AppDeps.db): scopes its flow through scanAndClear and blocks post-Promise.all mis-write.
    const notifyBeforeClear = notifyCount;
    let clearLeak: Promise<unknown> | null = null;
    activeHook = async (scope, tx, runOriginal) => {
      await runOriginal();
      await Promise.all([tx.getFirstAsync('SELECT 1'), tx.getFirstAsync('SELECT 2')]);
      clearLeak = scope.runAsync("INSERT INTO app_settings(key,value) VALUES('clear_outer_leak','1')");
      throw new Error('clear-abort');
    };
    await assert.rejects(() => clearAllData(appDeps), /clear-abort/);
    await assert.rejects(() => clearLeak!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='clear_outer_leak'"), null);
    // Meal row must remain intact because scanAndClear transaction rolled back.
    assert.ok(await appDb.getFirstAsync('SELECT 1 FROM meals WHERE id=?', [mealId]));
    assert.ok(notifyCount >= notifyBeforeClear);
  } finally {
    await lease.close().catch(() => undefined);
    env.cleanup();
  }
});
test('real SQLite saveHealthProfile enforces explicit ownership inside direct setTimeout callbacks', { timeout: 4000 }, async () => {
  const env = await makeEnv();
  const lease = new DatasetLease();
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    let activeHook: ((tx: SqlExecutor, runOriginal: () => Promise<void>) => Promise<void>) | null = null;
    const wrapScope = (scope: SqlDatabase): SqlDatabase => ({
      ...scope,
      transaction: task => scope.transaction(tx => activeHook ? activeHook(tx, () => task(tx)) : task(tx)),
    });
    const observedRoot = registerDatabaseScope({ ...baseDb }, () => wrapScope(createDatabaseScope(baseDb)));
    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(observedRoot, () => { notifyCount += 1; });
    const capturedDb = appDb;
    const input = {
      sex: 'male' as const, age: 30, heightCm: 175, weightKg: 70, activity: 'moderate' as const,
      goal: 'maintain' as const, healthScope: 'general' as const,
    };

    let leakedWrite: Promise<unknown> | null = null;
    activeHook = async (_tx, runOriginal) => {
      await runOriginal();
      await new Promise<void>((_resolve, reject) => {
        setTimeout(() => {
          leakedWrite = capturedDb.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_timer_root_write','leaked')");
          reject(new Error('profile-timer-root-abort'));
        }, 0);
      });
    };
    await assert.rejects(() => saveHealthProfile(appDb, input, null, env.clock.t), /profile-timer-root-abort/);
    await assert.rejects(() => leakedWrite!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_timer_root_write'"), null);
    assert.equal(notifyCount, 0);

    let leakedSelect: Promise<unknown> | null = null;
    activeHook = async (_tx, runOriginal) => {
      await runOriginal();
      await new Promise<void>((resolve, reject) => {
        setTimeout(() => {
          leakedSelect = capturedDb.getFirstAsync('SELECT 1 AS ok');
          leakedSelect!.then(() => resolve(), reject);
        }, 0);
      });
    };
    await assert.rejects(() => saveHealthProfile(appDb, input, null, env.clock.t), /nested db access inside transaction/);
    await assert.rejects(() => leakedSelect!, /nested db access inside transaction/);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(notifyCount, 0);
    const independent = createDatabaseScope(baseDb);
    assert.equal((await independent.getFirstAsync<{ ok: number }>('SELECT 12 AS ok'))?.ok, 12);
    await independent.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_timer_independent','ok')");

    let timerTx: SqlExecutor | null = null;
    activeHook = async (tx, runOriginal) => {
      timerTx = tx;
      await runOriginal();
      await new Promise<void>((resolve, reject) => {
        setTimeout(() => {
          void (async () => {
            const profile = await tx.getFirstAsync<{ revision: number }>("SELECT revision FROM health_profiles WHERE id='local'");
            assert.equal(profile?.revision, 1);
            await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_timer_tx','committed')");
          })().then(() => resolve(), reject);
        }, 0);
      });
    };
    await saveHealthProfile(appDb, input, null, env.clock.t);
    assert.equal((await appDb.getFirstAsync<{ revision: number }>("SELECT revision FROM health_profiles WHERE id='local'"))?.revision, 1);
    assert.equal((await appDb.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='profile_timer_tx'"))?.value, 'committed');
    assert.equal(notifyCount, 1);
    await assert.rejects(
      () => timerTx!.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_timer_stale_tx','rejected')"),
      /transaction is no longer active/,
    );
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_timer_stale_tx'"), null);
    assert.equal(notifyCount, 1);
  } finally {
    await lease.close().catch(() => undefined);
    env.cleanup();
  }
});

test('real SQLite saveHealthProfile contains in-flight writes across automatic rollback and commit', { timeout: 4000 }, async () => {
  const raw = new DatabaseSync(':memory:');
  const lease = new DatasetLease();
  const pending: Promise<unknown>[] = [];
  const injectFailure = Promise.withResolvers<void>();
  const failureReady = Promise.withResolvers<void>();
  const failureStarted = Promise.withResolvers<unknown>();
  const delayedRelease = Promise.withResolvers<void>();
  const commitReady = Promise.withResolvers<void>();
  const commitStart = Promise.withResolvers<void>();
  const commitStarted = Promise.withResolvers<void>();
  const commitRelease = Promise.withResolvers<void>();
  const events: string[] = [];
  let rollbackError: unknown = null;
  try {
    const exec: SqlExecutor = {
      execAsync: async sql => { raw.exec(sql); },
      runAsync: async (sql, params: SqlValue[] = []) => ({ changes: Number(raw.prepare(sql).run(...params).changes) }),
      getFirstAsync: async <T>(sql: string, params: SqlValue[] = []) => (raw.prepare(sql).get(...params) as T | undefined) ?? null,
      getAllAsync: async <T>(sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as T[],
    };
    await migrate(createSerializedDatabase(exec));
    const controlled = createSerializedDatabase({
      execAsync: async sql => {
        if (sql === 'ROLLBACK') {
          events.push('rollback');
          try { await exec.execAsync(sql); }
          catch (error) { rollbackError = error; throw error; }
          return;
        }
        if (sql === 'COMMIT') events.push('commit');
        return exec.execAsync(sql);
      },
      runAsync: async (sql, params) => {
        if (sql.includes("'profile_inflight_delayed'")) {
          await delayedRelease.promise;
          events.push('delayed-write');
        }
        if (sql.includes("'profile_inflight_commit'")) {
          commitStarted.resolve();
          await commitRelease.promise;
          events.push('commit-write');
        }
        if (sql.includes("'profile_inflight_independent'")) events.push('independent-write');
        return exec.runAsync(sql, params);
      },
      getFirstAsync: <T>(sql: string, params?: SqlValue[]) => {
        if (sql.includes('SELECT 21 AS ok')) events.push('independent-read');
        return exec.getFirstAsync<T>(sql, params);
      },
      getAllAsync: <T>(sql: string, params?: SqlValue[]) => exec.getAllAsync<T>(sql, params),
    });
    const baseDb = guardDatabaseWithLease(controlled, lease);
    let activeHook: ((tx: SqlExecutor, runOriginal: () => Promise<void>) => Promise<void>) | null = null;
    const wrapScope = (scope: SqlDatabase): SqlDatabase => ({
      ...scope,
      transaction: task => scope.transaction(tx => activeHook ? activeHook(tx, () => task(tx)) : task(tx)),
    });
    const observedRoot = registerDatabaseScope({ ...baseDb }, () => wrapScope(createDatabaseScope(baseDb)));
    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(observedRoot, () => { notifyCount += 1; });
    const input = {
      sex: 'male' as const, age: 30, heightCm: 175, weightKg: 70, activity: 'moderate' as const,
      goal: 'maintain' as const, healthScope: 'general' as const,
    };

    await controlled.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_inflight_failure','original')");
    let saveError: unknown = null;
    activeHook = async (tx, runOriginal) => {
      await runOriginal();
      failureReady.resolve();
      await injectFailure.promise;
      try {
        await Promise.all([
          tx.runAsync("INSERT OR ROLLBACK INTO app_settings(key,value) VALUES('profile_inflight_failure','changed')"),
          tx.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_inflight_delayed','rejected')"),
        ]);
      } catch (error) {
        failureStarted.resolve(error);
        throw error;
      }
    };
    const failedSave = saveHealthProfile(appDb, input, null, 1000);
    const failedOutcome = assert.rejects(failedSave, error => { saveError = error; return true; });
    pending.push(failedOutcome);
    await failureReady.promise;
    const independent = createDatabaseScope(baseDb);
    let independentReadSettled = false;
    const independentRead = independent.getFirstAsync<{ ok: number }>('SELECT 21 AS ok')
      .then(row => { independentReadSettled = true; return row; });
    const independentWrite = independent.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_inflight_independent','ok')");
    pending.push(independentRead, independentWrite);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(independentReadSettled, false);
    injectFailure.resolve();
    const sqliteError = await failureStarted.promise;
    assert.match(String(sqliteError), /UNIQUE constraint failed: app_settings.key/);
    delayedRelease.resolve();
    await failedOutcome;
    assert.equal(saveError, sqliteError, '保留原始 SQLite 唯一键错误');
    assert.equal((await independentRead)?.ok, 21);
    await independentWrite;
    assert.equal(events.includes('delayed-write'), false, '自动回滚后不得再把延迟写入送入驱动');
    assert.ok(events.indexOf('rollback') < events.indexOf('independent-read'), events.join(' -> '));
    assert.ok(events.indexOf('rollback') < events.indexOf('independent-write'), events.join(' -> '));
    assert.match(String(rollbackError), /no transaction is active/, '覆盖 SQLite 已自行结束事务后的显式 ROLLBACK');
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM health_profiles WHERE id='local'"), null);
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_inflight_delayed'"), null);
    assert.equal(
      (await appDb.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='profile_inflight_failure'"))?.value,
      'original',
    );
    assert.equal(notifyCount, 0);

    let staleTx: SqlExecutor | null = null;
    activeHook = async (tx, runOriginal) => {
      staleTx = tx;
      await runOriginal();
      commitReady.resolve();
      await commitStart.promise;
      await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_inflight_commit','committed')");
    };
    const saved = saveHealthProfile(appDb, input, null, 1000);
    pending.push(saved);
    await commitReady.promise;
    commitStart.resolve();
    await commitStarted.promise;
    commitRelease.resolve();
    const profile = await saved;
    assert.equal(profile.revision, 1);
    assert.equal((await appDb.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='profile_inflight_commit'"))?.value, 'committed');
    assert.ok(events.indexOf('commit-write') < events.indexOf('commit'), events.join(' -> '));
    assert.equal(notifyCount, 1);
    await assert.rejects(
      () => staleTx!.runAsync("INSERT INTO app_settings(key,value) VALUES('profile_inflight_stale','rejected')"),
      /transaction is no longer active/,
    );
    assert.equal(await appDb.getFirstAsync("SELECT 1 FROM app_settings WHERE key='profile_inflight_stale'"), null);
    assert.equal(notifyCount, 1);
  } finally {
    injectFailure.resolve();
    delayedRelease.resolve();
    commitStart.resolve();
    commitRelease.resolve();
    await Promise.allSettled(pending);
    await lease.close().catch(() => undefined);
    raw.close();
  }
});

test('real SQLite inline conditional receivers enforce tx ownership on both branches', { timeout: 4000 }, async () => {
  const env = await makeEnv();
  const lease = new DatasetLease();
  try {
    const baseDb = guardDatabaseWithLease(env.deps.db, lease);
    let notifyCount = 0;
    const appDb = instrumentCloudSyncWrites(baseDb, () => { notifyCount += 1; });
    const scopeA = createDatabaseScope(appDb);
    const scopeB = createDatabaseScope(appDb);
    const objectA = { db: scopeA };
    const objectB = { db: scopeB };
    let expectedNotifications = 0;
    for (const form of ['handles', 'objects'] as const) for (const flag of [false, true]) {
      const suffix = `${form}_${flag}`;
      const selected = form === 'handles' ? (flag ? scopeA : scopeB) : (flag ? objectA : objectB).db;
      const badWrite = async (tx: SqlExecutor) => {
        await tx.getFirstAsync('SELECT 1');
        await appDb.runAsync("INSERT INTO app_settings(key,value) VALUES(?, 'rejected')", [`inline_bad_write_${suffix}`]);
      };
      await assert.rejects(selected.transaction(badWrite), /nested db access inside transaction/);
      assert.equal(await appDb.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', [`inline_bad_write_${suffix}`]), null);
      assert.equal(notifyCount, expectedNotifications);

      const badRead = async () => { await appDb.getFirstAsync('SELECT 1'); };
      await assert.rejects(selected.readTransaction(badRead), /nested db access inside transaction/);

      const goodWrite = async (tx: SqlExecutor) => {
        await tx.runAsync("INSERT INTO app_settings(key,value) VALUES(?, 'committed')", [`inline_good_write_${suffix}`]);
      };
      await selected.transaction(goodWrite);
      expectedNotifications += 1;
      assert.equal(notifyCount, expectedNotifications);
      assert.equal(
        (await appDb.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', [`inline_good_write_${suffix}`]))?.value,
        'committed',
      );

      const asyncHelper = async (tx: SqlExecutor) => tx.getFirstAsync<{ ok: number }>('SELECT 1 AS ok');
      let readValue = 0;
      const goodRead = async (tx: SqlExecutor) => { readValue = (await asyncHelper(tx))?.ok ?? 0; };
      await selected.readTransaction(goodRead);
      assert.equal(readValue, 1);
      assert.equal(notifyCount, expectedNotifications);
    }
    assert.equal(notifyCount, 4);
  } finally {
    await lease.close().catch(() => undefined);
    env.cleanup();
  }
});

test('static architecture audit catches sync, post-await, and closure nested outer db references in transactions', () => {
  const badSync = `
    async function f(db) {
      await db.transaction(async tx => {
        await db.getFirstAsync('SELECT 1');
      });
    }
  `;
  const badAfterAwait = `
    async function f(deps) {
      await deps.db.readTransaction(async tx => {
        await tx.getFirstAsync('SELECT 1');
        await deps.db.getFirstAsync('SELECT 2');
      });
    }
  `;
  const badClosurePromiseAll = `
    async function f(db) {
      const writeOuter = () => db.runAsync('INSERT INTO t VALUES (1)');
      await db.transaction(async tx => {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await writeOuter();
      });
    }
  `;
  const badTransitiveClosure = `
    async function f(deps) {
      const leaf = () => deps.db.runAsync('INSERT INTO t VALUES (1)');
      const mid = async () => { await leaf(); };
      await deps.db.transaction(async tx => {
        await tx.getFirstAsync('SELECT 1');
        await mid();
      });
    }
  `;
  const good = `
    async function f(deps) {
      await deps.db.transaction(async tx => {
        await tx.getFirstAsync('SELECT 1');
        await tx.runAsync('UPDATE t SET x=1');
      });
    }
  `;
  assert.equal(auditTransactionNestingSource('badSync.ts', badSync).length, 1);
  assert.equal(auditTransactionNestingSource('badAfterAwait.ts', badAfterAwait).length, 1);
  assert.equal(auditTransactionNestingSource('badClosurePromiseAll.ts', badClosurePromiseAll).length, 1);
  assert.equal(auditTransactionNestingSource('badTransitiveClosure.ts', badTransitiveClosure).length, 1);
  assert.deepEqual(auditTransactionNestingSource('good.ts', good), []);
});
test('static architecture audit resolves same-named helpers by lexical binding without false positives', () => {
  // 1. Different scopes define same-named helper: legal helper(tx) passes, capturing helper() is blocked.
  const siblingSameName = `
    async function flowA(db) {
      const helper = () => db.runAsync('INSERT INTO t VALUES (1)');
      await db.transaction(async tx => {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await helper();
      });
    }
    async function flowB(db) {
      const helper = (tx) => tx.runAsync('INSERT INTO t VALUES (2)');
      await db.transaction(async tx => {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await helper(tx);
      });
    }
  `;
  const siblingHits = auditTransactionNestingSource('siblingSameName.ts', siblingSameName);
  assert.equal(siblingHits.length, 1);
  assert.match(siblingHits[0]!, /siblingSameName\.ts:6 closure "helper\(\)"/);

  // 2. Transitive same-named helpers (leaf/mid) in two scopes: only the capturing chain is flagged.
  const transitiveSameName = `
    async function safeFlow(db) {
      const leaf = (tx) => tx.runAsync('INSERT INTO t VALUES (1)');
      const mid = (tx) => leaf(tx);
      await db.transaction(async tx => {
        await mid(tx);
      });
    }
    async function unsafeFlow(db) {
      const leaf = () => db.runAsync('INSERT INTO t VALUES (2)');
      const mid = async () => { await leaf(); };
      await db.transaction(async tx => {
        await mid();
      });
    }
  `;
  const transitiveHits = auditTransactionNestingSource('transitiveSameName.ts', transitiveSameName);
  assert.equal(transitiveHits.length, 1);
  assert.match(transitiveHits[0]!, /transitiveSameName\.ts:13 closure "mid\(\)"/);

  // 3. Nested block & callback lexical shadowing on the same db binding: safe helper(tx) passes cleanly.
  const shadowedSameDb = `
    async function sameDbFlows(db) {
      {
        const helper = () => db.runAsync('BAD');
        void helper;
      }
      {
        const helper = (tx) => tx.runAsync('GOOD');
        await db.transaction(async tx => {
          await helper(tx);
        });
      }
      const outer = () => db.runAsync('BAD_OUTER');
      await db.transaction(async tx => {
        const outer = (e) => e.runAsync('GOOD_SHADOW');
        await outer(tx);
      });
      void outer;
    }
  `;
  assert.deepEqual(auditTransactionNestingSource('shadowedSameDb.ts', shadowedSameDb), []);

  // 4. Hoisted function declaration captured transitively is still caught.
  const hoistedTransitive = `
    async function hoisted(db) {
      const mid = () => leaf();
      await db.transaction(async tx => {
        await tx.getFirstAsync('SELECT 1');
        await mid();
      });
      function leaf() {
        return db.runAsync('INSERT INTO t VALUES (1)');
      }
    }
  `;
  const hoistedHits = auditTransactionNestingSource('hoisted.ts', hoistedTransitive);
  assert.equal(hoistedHits.length, 1);
  assert.match(hoistedHits[0]!, /closure "mid\(\)"/);

  // 5. Class methods with same name across two classes: good this.helper(tx) passes, bad transitive this.mid() is caught.
  const classMethods = `
    class SafeSync {
      async helper(tx) { return tx.runAsync('INSERT INTO t VALUES (1)'); }
      async mid(tx) { return this.helper(tx); }
      async run() {
        await this.db.transaction(async tx => {
          await this.mid(tx);
        });
      }
    }
    class BadSync {
      async helper() { return this.db.runAsync('INSERT INTO t VALUES (2)'); }
      async mid() { return this.helper(); }
      async run() {
        await this.db.transaction(async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await this.mid();
        });
      }
    }
  `;
  const classHits = auditTransactionNestingSource('classMethods.ts', classMethods);
  assert.equal(classHits.length, 1);
  assert.match(classHits[0]!, /method "this\.mid\(\)"/);
});

test('static architecture audit checks named callbacks and derived/raw handle associations', () => {
  const badNamedAndDerived = `
    async function flow(rawDb) {
      const scope = createDatabaseScope(rawDb);
      async function namedWrite(tx) {
        await tx.getFirstAsync('SELECT 1');
        await rawDb.runAsync('INSERT INTO t VALUES (1)');
      }
      await scope.transaction(namedWrite);
      async function namedRead(tx) {
        await Promise.all([tx.getFirstAsync('SELECT 2')]);
        await rawDb.getFirstAsync('SELECT 3');
      }
      await scope.readTransaction(namedRead);
    }
  `;
  const hits = auditTransactionNestingSource('namedDerived.ts', badNamedAndDerived);
  assert.equal(hits.length, 2);
  assert.ok(hits.every(hit => /nested outer .* access inside transaction callback/.test(hit)));

  const badCapturedRootAlias = `
    async function flow(rawDeps) {
      const { db: capturedDb } = rawDeps;
      const deps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
      async function writeCaptured() {
        await capturedDb.runAsync('INSERT INTO t VALUES (1)');
      }
      async function namedWrite(tx) {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await writeCaptured();
      }
      await deps.db.transaction(namedWrite);
      await deps.db.readTransaction(async tx => {
        await tx.getFirstAsync('SELECT 2');
        await capturedDb.getFirstAsync('SELECT 3');
      });
    }
  `;
  const aliasHits = auditTransactionNestingSource('capturedRootAlias.ts', badCapturedRootAlias);
  assert.equal(aliasHits.length, 2);
  assert.match(aliasHits[0]!, /closure "writeCaptured\(\)"/);
  assert.match(aliasHits[1]!, /nested outer "deps\.db" access inside transaction callback/);
  const directAliasHits = auditTransactionNestingSource(
    'directRootAlias.ts',
    badCapturedRootAlias.replace('const { db: capturedDb } = rawDeps;', 'const capturedDb = rawDeps.db;'),
  );
  assert.equal(directAliasHits.length, 2);
  assert.match(directAliasHits[0]!, /closure "writeCaptured\(\)"/);
  assert.match(directAliasHits[1]!, /nested outer "deps\.db" access inside transaction callback/);
  const delayedAliasHits = auditTransactionNestingSource(
    'delayedRootAlias.ts',
    badCapturedRootAlias.replace(
      'const { db: capturedDb } = rawDeps;',
      'let capturedDb;\n      capturedDb = rawDeps.db;',
    ),
  );
  assert.equal(delayedAliasHits.length, 2);
  assert.match(delayedAliasHits[0]!, /closure "writeCaptured\(\)"/);
  assert.match(delayedAliasHits[1]!, /nested outer "deps\.db" access inside transaction callback/);

  const goodNamed = `
    async function flow(rawDb) {
      const scope = createDatabaseScope(rawDb);
      async function work(tx) {
        await tx.getFirstAsync('SELECT 1');
        await tx.runAsync('UPDATE t SET x=1');
      }
      await scope.transaction(work);
      await scope.readTransaction(work);
    }
  `;
  assert.deepEqual(auditTransactionNestingSource('goodNamed.ts', goodNamed), []);

  const badObjectSpread = `
    async function flow(rawDeps) {
      const deps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
      async function namedWrite(tx) {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await rawDeps.db.runAsync('INSERT INTO t VALUES (1)');
      }
      await deps.db.transaction(namedWrite);
      await deps.db.readTransaction(async tx => {
        await tx.getFirstAsync('SELECT 2');
        await rawDeps.db.getFirstAsync('SELECT 3');
      });
    }
  `;
  const spreadHits = auditTransactionNestingSource('objectSpread.ts', badObjectSpread);
  assert.equal(spreadHits.length, 2);
  assert.ok(spreadHits.every(hit => /nested outer "deps\.db" access inside transaction callback/.test(hit)));

  const goodObjectSpread = `
    async function flow(rawDeps) {
      const deps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
      async function namedWrite(tx) {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await tx.runAsync('INSERT INTO t VALUES (1)');
      }
      await deps.db.transaction(namedWrite);
    }
  `;
  assert.deepEqual(auditTransactionNestingSource('goodObjectSpread.ts', goodObjectSpread), []);
});

test('static architecture audit uses alias bindings effective at each transaction call', () => {
  const reassignedAfterTransactions = `
    async function flow(rawDeps, independentDeps) {
      let capturedDb;
      capturedDb = rawDeps.db;
      const deps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
      async function writeCaptured() {
        await capturedDb.getAllAsync('WITH changed AS (SELECT 1) INSERT INTO t SELECT * FROM changed RETURNING id');
      }
      async function namedWrite(tx) {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await capturedDb.getFirstAsync('WITH changed AS (SELECT 1) INSERT INTO t SELECT * FROM changed RETURNING id');
      }
      async function namedHelperWrite(tx) {
        await Promise.all([tx.getFirstAsync('SELECT 2')]);
        await writeCaptured();
      }
      await deps.db.transaction(namedWrite);
      await deps.db.transaction(namedHelperWrite);
      capturedDb = independentDeps.db;
    }
  `;
  const hits = auditTransactionNestingSource('reassignedAfterTransactions.ts', reassignedAfterTransactions);
  assert.equal(hits.length, 2);
  assert.match(hits[0]!, /nested outer "deps\.db" access inside transaction callback/);
  assert.match(hits[1]!, /closure "writeCaptured\(\)"/);

  const conditionallyReassigned = reassignedAfterTransactions
    .replace('capturedDb = rawDeps.db;', 'capturedDb = rawDeps.db;\n      if (useOther) capturedDb = independentDeps.db;')
    .replace('      capturedDb = independentDeps.db;\n    }', '    }');
  const conditionalHits = auditTransactionNestingSource('conditionallyReassigned.ts', conditionallyReassigned);
  assert.equal(conditionalHits.length, 2, '条件为假时仍会使用根句柄；条件为真时切到独立句柄也不能抹掉该来源');
  assert.match(conditionalHits[0]!, /nested outer "deps\.db" access inside transaction callback/);
  assert.match(conditionalHits[1]!, /closure "writeCaptured\(\)"/);

  const independentBeforeTransaction = `
    async function flow(rawDeps, independentDeps) {
      let capturedDb = rawDeps.db;
      const deps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
      capturedDb = independentDeps.db;
      await deps.db.transaction(async tx => {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await capturedDb.runAsync('INSERT INTO independent VALUES (1)');
      });
    }
  `;
  assert.deepEqual(auditTransactionNestingSource('independentBeforeTransaction.ts', independentBeforeTransaction), []);

  const conditionallyIndependent = `
    async function flow(rawDeps, independentDeps, otherDeps, useOther) {
      let capturedDb = independentDeps.db;
      if (useOther) capturedDb = otherDeps.db;
      const deps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
      await deps.db.transaction(async tx => {
        await capturedDb.runAsync('INSERT INTO independent VALUES (1)');
      });
    }
  `;
  assert.deepEqual(auditTransactionNestingSource('conditionallyIndependent.ts', conditionallyIndependent), []);
});

test('static architecture audit keeps root sources through copied aliases and ternary assignment', () => {
  const copiedAlias = `
    async function saveHealthProfile(rawDeps, otherDeps, flag) {
      let selected = rawDeps.db;
      if (flag) selected = otherDeps.db;
      const captured = selected;
      const deps = { ...rawDeps, db: createDatabaseScope(rawDeps.db) };
      async function namedWrite(tx) {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await captured.getAllAsync('WITH changed AS (SELECT 1) INSERT INTO t SELECT * FROM changed RETURNING id');
      }
      await deps.db.transaction(namedWrite);
    }
  `;
  const copiedHits = auditTransactionNestingSource('copiedAlias.ts', copiedAlias);
  assert.equal(copiedHits.length, 1);
  assert.match(copiedHits[0]!, /nested outer "deps\.db" access inside transaction callback/);

  const ternaryAlias = copiedAlias.replace(
    'let selected = rawDeps.db;\n      if (flag) selected = otherDeps.db;\n      const captured = selected;',
    'let captured;\n      captured = flag ? otherDeps.db : rawDeps.db;',
  );
  const ternaryHits = auditTransactionNestingSource('ternaryAlias.ts', ternaryAlias);
  assert.equal(ternaryHits.length, 1);
  assert.match(ternaryHits[0]!, /nested outer "deps\.db" access inside transaction callback/);

  const independentAliases = copiedAlias
    .replace('let selected = rawDeps.db;', 'let selected = otherDeps.db;')
    .replace('if (flag) selected = otherDeps.db;', 'if (flag) selected = thirdDeps.db;');
  assert.deepEqual(auditTransactionNestingSource('independentCopiedAlias.ts', independentAliases), []);
  const independentTernary = ternaryAlias.replace('captured = flag ? otherDeps.db : rawDeps.db;', 'captured = flag ? otherDeps.db : thirdDeps.db;');
  assert.deepEqual(auditTransactionNestingSource('independentTernaryAlias.ts', independentTernary), []);
});

test('static architecture audit checks every conditional transaction receiver source', () => {
  const conditionalReceiver = `
    async function flow(rawDeps, otherDeps, thirdDeps, flag) {
      const scopeA = createDatabaseScope(rawDeps.db);
      const scopeB = createDatabaseScope(otherDeps.db);
      const chosen = flag ? scopeA : scopeB;
      await chosen.transaction(async tx => {
        await tx.getFirstAsync('SELECT 1');
        await rawDeps.db.runAsync('INSERT INTO t VALUES (1)');
      });
      async function namedRead(tx) {
        await tx.getFirstAsync('SELECT 2');
        await rawDeps.db.getFirstAsync('SELECT 3');
      }
      await chosen.readTransaction(namedRead);
      const asyncHelper = async () => {
        await rawDeps.db.runAsync('INSERT INTO t VALUES (2)');
      };
      await chosen.transaction(async tx => {
        await tx.getFirstAsync('SELECT 4');
        await asyncHelper();
      });
    }
  `;
  const hits = auditTransactionNestingSource('conditionalReceiver.ts', conditionalReceiver);
  assert.equal(hits.length, 3);
  assert.equal(hits.filter(hit => /nested outer "chosen" access/.test(hit)).length, 2);
  assert.equal(hits.filter(hit => /closure "asyncHelper\(\)"/.test(hit)).length, 1);

  const swapped = conditionalReceiver.replace('flag ? scopeA : scopeB', 'flag ? scopeB : scopeA');
  const swappedHits = auditTransactionNestingSource('conditionalReceiverSwapped.ts', swapped);
  assert.equal(swappedHits.length, 3);
  assert.equal(swappedHits.filter(hit => /nested outer "chosen" access/.test(hit)).length, 2);
  assert.equal(swappedHits.filter(hit => /closure "asyncHelper\(\)"/.test(hit)).length, 1);

  const unrelated = conditionalReceiver.replaceAll('createDatabaseScope(rawDeps.db)', 'createDatabaseScope(thirdDeps.db)');
  assert.deepEqual(auditTransactionNestingSource('unrelatedConditionalReceiver.ts', unrelated), []);
});

test('static architecture audit requires explicit tx in direct timer callbacks', () => {
  const badTimer = `
    async function flow(rawDeps) {
      const db = createDatabaseScope(rawDeps.db);
      await db.transaction(async tx => {
        await new Promise((resolve, reject) => {
          setTimeout(() => {
            rawDeps.db.runAsync('INSERT INTO t VALUES (1)').then(resolve, reject);
          }, 0);
        });
      });
    }
  `;
  const hits = auditTransactionNestingSource('badTimer.ts', badTimer);
  assert.equal(hits.length, 1);
  assert.match(hits[0]!, /nested outer "db" access inside transaction callback/);
  assert.deepEqual(auditTransactionNestingSource('goodTimer.ts', badTimer.replace('rawDeps.db.runAsync', 'tx.runAsync')), []);
});

test('static architecture audit enumerates inline conditional transaction receivers', () => {
  const inlineConditional = `
    async function saveHealthProfile(rawDeps, otherDeps, thirdDeps, flag) {
      const scopeA = createDatabaseScope(rawDeps.db);
      const scopeB = createDatabaseScope(otherDeps.db);
      async function namedWrite(tx) {
        await tx.getFirstAsync('SELECT 1');
        await rawDeps.db.runAsync('INSERT INTO t VALUES (1)');
      }
      await (flag ? scopeA : scopeB).transaction(namedWrite);
      const asyncHelper = async () => {
        await rawDeps.db.getFirstAsync('SELECT 2');
      };
      async function namedRead(tx) {
        await tx.getFirstAsync('SELECT 3');
        await asyncHelper();
      }
      await (flag ? scopeA : scopeB).readTransaction(namedRead);
    }
  `;
  const hits = auditTransactionNestingSource('inlineConditional.ts', inlineConditional);
  assert.equal(hits.length, 2);
  assert.equal(hits.filter(hit => /nested outer "scopeA" access/.test(hit)).length, 1);
  assert.equal(hits.filter(hit => /closure "asyncHelper\(\)".*outer "scopeA"/.test(hit)).length, 1);

  const swapped = inlineConditional.replaceAll('flag ? scopeA : scopeB', 'flag ? scopeB : scopeA');
  const swappedHits = auditTransactionNestingSource('inlineConditionalSwapped.ts', swapped);
  assert.equal(swappedHits.length, 2);
  assert.equal(swappedHits.filter(hit => /nested outer "scopeA" access/.test(hit)).length, 1);
  assert.equal(swappedHits.filter(hit => /closure "asyncHelper\(\)".*outer "scopeA"/.test(hit)).length, 1);

  const unrelated = inlineConditional.replaceAll('createDatabaseScope(rawDeps.db)', 'createDatabaseScope(thirdDeps.db)');
  assert.deepEqual(auditTransactionNestingSource('unrelatedInlineConditional.ts', unrelated), []);
  const onlyTx = inlineConditional
    .replace("await rawDeps.db.runAsync('INSERT INTO t VALUES (1)');", "await tx.runAsync('INSERT INTO t VALUES (1)');")
    .replace('const asyncHelper = async () => {', 'const asyncHelper = async (tx) => {')
    .replace("await rawDeps.db.getFirstAsync('SELECT 2');", "await tx.getFirstAsync('SELECT 2');")
    .replace('await asyncHelper();', 'await asyncHelper(tx);');
  assert.deepEqual(auditTransactionNestingSource('onlyTxInlineConditional.ts', onlyTx), []);
});

test('static architecture audit enumerates conditional objects before their db property', () => {
  const conditionalObjects = `
    async function saveHealthProfile(rawDeps, otherDeps, thirdDeps, flag) {
      async function namedWrite(tx) {
        await tx.getFirstAsync('SELECT 1');
        await rawDeps.db.runAsync('INSERT INTO t VALUES (1)');
      }
      await (flag ? rawDeps : otherDeps).db.transaction(namedWrite);
      const asyncHelper = async () => {
        await rawDeps.db.getFirstAsync('SELECT 2');
      };
      async function namedRead(tx) {
        await tx.getFirstAsync('SELECT 3');
        await asyncHelper();
      }
      await (flag ? otherDeps : rawDeps).db.readTransaction(namedRead);
    }
  `;
  const assertBothBranches = (label: string, source: string) => {
    const hits = auditTransactionNestingSource(label, source);
    assert.equal(hits.length, 2);
    assert.equal(hits.filter(hit => /nested outer "rawDeps\.db" access/.test(hit)).length, 1);
    assert.equal(hits.filter(hit => /closure "asyncHelper\(\)".*outer "rawDeps\.db"/.test(hit)).length, 1);
  };
  assertBothBranches('conditionalObjects.ts', conditionalObjects);
  const swapped = conditionalObjects
    .replace('(flag ? rawDeps : otherDeps).db.transaction', '(flag ? otherDeps : rawDeps).db.transaction')
    .replace('(flag ? otherDeps : rawDeps).db.readTransaction', '(flag ? rawDeps : otherDeps).db.readTransaction');
  assertBothBranches('conditionalObjectsSwapped.ts', swapped);

  const unrelated = conditionalObjects
    .replace('(flag ? rawDeps : otherDeps).db.transaction', '(flag ? thirdDeps : otherDeps).db.transaction')
    .replace('(flag ? otherDeps : rawDeps).db.readTransaction', '(flag ? otherDeps : thirdDeps).db.readTransaction');
  assert.deepEqual(auditTransactionNestingSource('unrelatedConditionalObjects.ts', unrelated), []);
  const onlyTx = conditionalObjects
    .replace("await rawDeps.db.runAsync('INSERT INTO t VALUES (1)');", "await tx.runAsync('INSERT INTO t VALUES (1)');")
    .replace('const asyncHelper = async () => {', 'const asyncHelper = async (tx) => {')
    .replace("await rawDeps.db.getFirstAsync('SELECT 2');", "await tx.getFirstAsync('SELECT 2');")
    .replace('await asyncHelper();', 'await asyncHelper(tx);');
  assert.deepEqual(auditTransactionNestingSource('onlyTxConditionalObjects.ts', onlyTx), []);
});
