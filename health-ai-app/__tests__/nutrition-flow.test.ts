import test from 'node:test';
import assert from 'node:assert/strict';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { describeMealStatus, summarizeRecognition } from '../src/features/meals/mealStatus.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { findMealRecord, listActiveMeals, queueMealCorrection } from '../src/infrastructure/persistence/mealRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { TEST_KEY, VALID_RECOGNITION, makeEnv, okCompletion, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function readyEnvironment() {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return env;
}

async function createRecognizedMeal(env: Awaited<ReturnType<typeof readyEnvironment>>) {
  const sourceUri = await writeFakePhoto(env.srcDir, 'meal.jpg');
  const saved = await submitPhoto(env.deps, { clientOpId: 'meal-op', sourceUri, captureSource: 'camera', width: 320, height: 240,
    capturedAtUtc: null, recognizeWithConsent: true });
  assert.equal((await runPendingJobs(env.deps)).completed, 1);
  return saved.mealId;
}

test('fixture recognition parses item macros, persists a snapshot and contributes to today totals', async () => {
  const env = await readyEnvironment();
  try {
    const mealId = await createRecognizedMeal(env);
    const row = await findMealRecord(env.deps.db, mealId);
    assert.ok(row);
    const dashboard = await loadDashboard(env.deps.db, env.clock.t, 480);
    assert.equal(dashboard.statisticsDate, '2026-10-26');
    assert.deepEqual(dashboard.total && { kcal: dashboard.total.kcal, protein: dashboard.total.protein,
      fat: dashboard.total.fat, carbs: dashboard.total.carbs }, { kcal: 195, protein: 4, fat: 0.4, carbs: 42 });
    assert.equal(dashboard.meals[0]?.nutrition?.kcal, 195);
    assert.equal(dashboard.incompleteCount, 0);
    assert.equal(row?.meal_status, 'completed');
    const status = describeMealStatus({ status: row!.meal_status,
      recognition: summarizeRecognition(row!.job_state, row!.result_json), hasNutrition: true,
      photoAvailable: true, hasKey: true, keyPaused: false, jobState: row!.job_state });
    assert.equal(status.kind, 'estimated');
    assert.equal(status.counted, true);
    assert.equal(env.calls.length, 1, 'only a fake fetch fixture is used');
  } finally { env.cleanup(); }
});

test('same-photo correction saves its hint, preserves old nutrition on failure, then replaces that meal on success', async () => {
  const env = await readyEnvironment();
  try {
    const mealId = await createRecognizedMeal(env);
    const before = (await listActiveMeals(env.deps.db))[0]!;
    const keyInstanceId = (await env.deps.keys.verifiedInstance())!;
    env.clock.t += 1;
    await queueMealCorrection(env.deps.db, { mealId, jobId: 'correction-failed', description: '一碗螺蛳粉',
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId });
    env.setResponder(async () => okCompletion('{invalid json'));
    const failed = await runPendingJobs(env.deps);
    assert.equal(failed.failed, 1);
    let row = await findMealRecord(env.deps.db, mealId);
    assert.equal(row?.user_description, '一碗螺蛳粉');
    assert.equal(row?.photo_id, before.photo_id);
    assert.equal(row?.job_state, 'failed_final');
    assert.equal(row?.meal_status, 'completed');
    assert.equal(JSON.parse(row!.result_json!).food_items[0].display_name, '米饭');
    let dashboard = await loadDashboard(env.deps.db, env.clock.t, 480);
    assert.equal(dashboard.total?.kcal, 195, 'failed correction keeps the original snapshot counted');
    const failedStatus = describeMealStatus({ status: row!.meal_status, recognition: summarizeRecognition('completed', row!.result_json),
      hasNutrition: true, photoAvailable: true, hasKey: true, keyPaused: false, jobState: row!.job_state });
    assert.equal(failedStatus.kind, 'failed');
    assert.equal(failedStatus.counted, true);

    const corrected = JSON.parse(VALID_RECOGNITION) as { food_items: Record<string, unknown>[] } & Record<string, unknown>;
    corrected.food_items[0] = { ...corrected.food_items[0], display_name: '螺蛳粉', estimated_portion_g: 420,
      portion_lower_g: 400, portion_upper_g: 450, kcal: 530, protein_g: 18, fat_g: 16, carbs_g: 72 };
    env.clock.t += 1;
    await queueMealCorrection(env.deps.db, { mealId, jobId: 'correction-success', description: '一碗螺蛳粉',
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId });
    env.setResponder(async () => okCompletion(JSON.stringify(corrected)));
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    row = await findMealRecord(env.deps.db, mealId);
    assert.equal(row?.meal_id, mealId);
    assert.equal(row?.photo_id, before.photo_id);
    assert.equal(JSON.parse(row!.result_json!).food_items[0].display_name, '螺蛳粉');
    assert.equal(env.calls.length, 3);
    const requestBody = env.calls[2]!.body as { messages: { role: string; content: { type: string; text?: string; image_url?: { url: string } }[] }[] };
    const sentContent = requestBody.messages[1]!.content;
    assert.match(sentContent[0]!.text!, /用户补充线索：一碗螺蛳粉/);
    assert.equal(sentContent[1]!.image_url!.url, 'data:image/jpeg;base64,QUJDRA==');
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM meals'))?.n, 1);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>("SELECT count(*) n FROM food_items WHERE meal_id=? AND status='active'", [mealId]))?.n, 1);
    dashboard = await loadDashboard(env.deps.db, env.clock.t, 480);
    assert.deepEqual(dashboard.total && { kcal: dashboard.total.kcal, protein: dashboard.total.protein,
      fat: dashboard.total.fat, carbs: dashboard.total.carbs }, { kcal: 530, protein: 18, fat: 16, carbs: 72 });
  } finally { env.cleanup(); }
});
