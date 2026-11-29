import test from 'node:test';
import assert from 'node:assert/strict';
import { clearAllData } from '../src/application/clearData.ts';
import { deleteMeal, deleteMeals } from '../src/application/keyAndMaintenance.ts';
import { askRecipeAssistant } from '../src/application/recipeAssistant.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { describeAskFailure } from '../src/features/recipes/assistantCopy.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function setup() {
  const env = await makeEnv();
  env.enableAi();
  const meal = await submitPhoto(env.deps, { clientOpId: 'audit', sourceUri: await writeFakePhoto(env.srcDir, 'audit.jpg'), captureSource: 'camera', width: 1, height: 1 });
  return { env, meal };
}

for (const action of ['delete', 'batch', 'clear'] as const) {
  test(`${action} aborts an in-flight recognition and never refunds a possibly delivered request`, async () => {
    const { env, meal } = await setup();
    try {
      let started!: () => void;
      const ready = new Promise<void>(resolve => { started = resolve; });
      env.setResponder(async () => {
        started();
        return new Promise(() => {});
      });
      const run = runPendingJobs(env.deps, { targetJobId: meal.jobId });
      await ready;
      if (action === 'clear') await clearAllData(env.deps);
      else if (action === 'batch') await deleteMeals(env.deps, [meal.mealId]);
      else await deleteMeal(env.deps, meal.mealId);
      await run;
      assert.equal(env.calls.length, 1);
      if (action === 'clear') assert.equal((await env.deps.db.getAllAsync('SELECT * FROM ai_jobs')).length, 0);
      else {
        const consent = await env.deps.db.getFirstAsync<{ state: string; remaining_requests: number }>('SELECT state,remaining_requests FROM job_cost_consents');
        assert.equal(consent!.state, 'granted');
        assert.equal(consent!.remaining_requests, 0);
        assert.equal((await env.deps.db.getFirstAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts'))!.outcome, 'reserved');
      }
    } finally { env.cleanup(); }
  });
}

test('recipe assistant immediately reports active recognition without creating authorization', async () => {
  const { env, meal } = await setup();
  try {
    let finish!: () => void;
    const waiting = new Promise<void>(resolve => { finish = resolve; });
    const prepare = env.deps.prepareImage;
    env.deps.prepareImage = async uri => { await waiting; return prepare(uri); };
    const run = runPendingJobs(env.deps, { targetJobId: meal.jobId });
    try {
      const result = await askRecipeAssistant(env.deps, [], '推荐一道菜');
      assert.deepEqual(result, { kind: 'recognition_busy' });
      assert.equal(describeAskFailure({ kind: 'recognition_busy' }).text, '正在识别餐食，完成后再试吧。');
      assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM recipe_ai_requests'), []);
    } finally { finish(); await run; }
  } finally { env.cleanup(); }
});



test('clear enables secure deletion and compacts outside the delete transaction; compaction failure does not block cleanup', async () => {
  const { env } = await setup();
  try {
    assert.equal((await env.deps.db.getFirstAsync<{ secure_delete: number }>('PRAGMA secure_delete'))!.secure_delete, 1);
    const exec = env.deps.db.execAsync;
    const operations: string[] = [];
    env.deps.db.execAsync = async sql => {
      operations.push(sql);
      if (sql.includes('wal_checkpoint')) {
        assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM meals'), []);
        throw new Error('checkpoint busy');
      }
      return exec(sql);
    };
    await clearAllData(env.deps);
    assert.deepEqual(operations, ['PRAGMA wal_checkpoint(TRUNCATE);', 'VACUUM;']);
    assert.deepEqual(await env.deps.files.listAllPhotos(), []);
  } finally { env.cleanup(); }
});
