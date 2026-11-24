import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { createMealDetailReader } from '../src/application/mealDetail.ts';
import { createRecordsDataSource } from '../src/application/recordsData.ts';
import { prepareStartupState } from '../src/application/startupQueries.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { APPEND_PREFIX } from '../src/domain/meals/appendOperation.ts';
import { completeJob, findMealRecord, listRecordDates, updateMealDate } from '../src/infrastructure/persistence/mealRepository.ts';
import type { SqlDatabase, SqlValue } from '../src/infrastructure/persistence/sqlDatabase.ts';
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
    async function explain(sql: string, params?: SqlValue[]) {
      // Observe only the two detail queries affected by this change.
      if (!sql.includes("append_review.status')='pending'") && !sql.includes('SELECT j.idempotency_key,j.result_json,j.photo_id')) return;
      const rows = await deps.db.getAllAsync<{ detail: string }>('EXPLAIN QUERY PLAN ' + sql, params);
      plans.push(rows.map(row => row.detail));
    }
    const db: SqlDatabase = {
      ...deps.db,
      getFirstAsync: async <T>(sql: string, params?: SqlValue[]) => {
        await explain(sql, params);
        return deps.db.getFirstAsync<T>(sql, params);
      },
      getAllAsync: async <T>(sql: string, params?: SqlValue[]) => {
        await explain(sql, params);
        return deps.db.getAllAsync<T>(sql, params);
      },
    };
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
