import assert from 'node:assert/strict';
import test from 'node:test';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { setMealType, updateMealDate } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, TEST_KEY, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('editing a meal date and slot changes only local meal metadata, not AI jobs or fee records', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const { mealId } = await submitPhoto(env.deps, {
      clientOpId: 'meal-edit-local-only',
      sourceUri: await writeFakePhoto(env.srcDir, 'meal-edit-local-only.jpg'),
      captureSource: 'camera',
      width: 10,
      height: 10,
      recognizeWithConsent: true,
    });
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    assert.equal(env.calls.length, 1, 'the one setup request uses the injected fake transport');

    const beforeJobs = await env.deps.db.getAllAsync(
      'SELECT * FROM ai_jobs WHERE meal_id=? ORDER BY id', [mealId],
    );
    const beforeConsents = await env.deps.db.getAllAsync(
      'SELECT * FROM job_cost_consents WHERE job_id IN (SELECT id FROM ai_jobs WHERE meal_id=?) ORDER BY job_id', [mealId],
    );
    const beforeAttempts = await env.deps.db.getAllAsync(
      'SELECT * FROM job_request_attempts WHERE job_id IN (SELECT id FROM ai_jobs WHERE meal_id=?) ORDER BY id', [mealId],
    );
    assert.equal(beforeJobs.length, 1);
    assert.equal(beforeConsents.length, 1);
    assert.equal(beforeAttempts.length, 1);

    await updateMealDate(env.deps.db, mealId, {
      selectedDate: '2026-10-25', minDate: '2026-10-01', today: '2026-10-26', now: env.clock.t,
    });
    await setMealType(env.deps.db, mealId, '晚餐', env.clock.t + 1);

    assert.deepEqual(await env.deps.db.getAllAsync(
      'SELECT * FROM ai_jobs WHERE meal_id=? ORDER BY id', [mealId],
    ), beforeJobs);
    assert.deepEqual(await env.deps.db.getAllAsync(
      'SELECT * FROM job_cost_consents WHERE job_id IN (SELECT id FROM ai_jobs WHERE meal_id=?) ORDER BY job_id', [mealId],
    ), beforeConsents);
    assert.deepEqual(await env.deps.db.getAllAsync(
      'SELECT * FROM job_request_attempts WHERE job_id IN (SELECT id FROM ai_jobs WHERE meal_id=?) ORDER BY id', [mealId],
    ), beforeAttempts);
    const editedMeal = await env.deps.db.getFirstAsync<{ statistics_date: string; meal_type: string }>(
      'SELECT statistics_date, meal_type FROM meals WHERE id=?', [mealId],
    );
    assert.equal(editedMeal?.statistics_date, '2026-10-25');
    assert.equal(editedMeal?.meal_type, '晚餐');
    assert.equal(env.calls.length, 1, 'metadata edits do not issue more AI requests');
  } finally { env.cleanup(); }
});
