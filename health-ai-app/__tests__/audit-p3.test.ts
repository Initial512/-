import test from 'node:test';
import assert from 'node:assert/strict';
import { clearAllData } from '../src/application/clearData.ts';
import { deleteMeal, deleteMeals } from '../src/application/keyAndMaintenance.ts';
import { askRecipeAssistant } from '../src/application/recipeAssistant.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { describeAskFailure } from '../src/features/recipes/assistantCopy.ts';
import { createApiKeyStore } from '../src/infrastructure/secrets/apiKeyStore.ts';
import { TEST_KEY, makeEnv, writeFakePhoto, hangUntilAborted, okCompletion, VALID_RECOGNITION } from './helpers/nodeAdapters.ts';

async function setup() {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  const meal = await submitPhoto(env.deps, { clientOpId: 'audit', sourceUri: await writeFakePhoto(env.srcDir, 'audit.jpg'), captureSource: 'camera', width: 1, height: 1, recognizeWithConsent: true });
  return { env, meal };
}

test('verified credentials read each SecureStore entry once without caching', async () => {
  const values = new Map<string, string>();
  const reads: string[] = [];
  const store = createApiKeyStore({
    getItemAsync: async key => { reads.push(key); return values.get(key) ?? null; },
    setItemAsync: async (key, value) => { values.set(key, value); },
    deleteItemAsync: async key => { values.delete(key); },
  }, () => 'audit-instance');
  await store.save(TEST_KEY); await store.markVerified(100);
  reads.length = 0;
  assert.deepEqual(await store.loadVerified(), { key: TEST_KEY, instance: 'audit-instance' });
  assert.equal(reads.length, 3); assert.equal(new Set(reads).size, 3);
  await store.remove();
  assert.deepEqual(await store.loadVerified(), { key: null, instance: null });
});

for (const action of ['delete', 'batch', 'clear'] as const) {
  test(`${action} aborts an in-flight recognition and never refunds a possibly delivered request`, async () => {
    const { env, meal } = await setup();
    try {
      let started!: () => void;
      const ready = new Promise<void>(resolve => { started = resolve; });
      let signal!: AbortSignal;
      env.setResponder(async (_call, requestSignal) => {
        signal = requestSignal; started();
        return hangUntilAborted(requestSignal);
      });
      const run = runPendingJobs(env.deps);
      await ready;
      if (action === 'clear') await clearAllData(env.deps);
      else if (action === 'batch') await deleteMeals(env.deps, [meal.mealId]);
      else await deleteMeal(env.deps, meal.mealId);
      await run;
      assert.equal(signal.aborted, true);
      assert.equal(env.calls.length, 1);
      if (action === 'clear') assert.equal((await env.deps.db.getAllAsync('SELECT * FROM ai_jobs')).length, 0);
      else {
        const consent = await env.deps.db.getFirstAsync<{ state: string; remaining_requests: number }>('SELECT state,remaining_requests FROM job_cost_consents');
        assert.equal(consent!.state, 'delivery_uncertain');
        assert.equal(consent!.remaining_requests, 2);
        assert.equal((await env.deps.db.getFirstAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts'))!.outcome, 'delivery_uncertain');
      }
    } finally { env.cleanup(); }
  });
}

test('recipe assistant immediately reports active recognition without creating authorization', async () => {
  const { env } = await setup();
  try {
    let finish!: () => void;
    const waiting = new Promise<void>(resolve => { finish = resolve; });
    const prepare = env.deps.prepareImage;
    env.deps.prepareImage = async uri => { await waiting; return prepare(uri); };
    const run = runPendingJobs(env.deps);
    try {
      const result = await askRecipeAssistant(env.deps, [], '推荐一道菜');
      assert.deepEqual(result, { kind: 'recognition_busy' });
      assert.equal(describeAskFailure({ kind: 'recognition_busy' }).text, '正在识别餐食，完成后再试吧。');
      assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM recipe_ai_requests'), []);
    } finally { finish(); await run; }
  } finally { env.cleanup(); }
});

test('unexpected failure after reservation refunds budget and immediately releases the lease', async () => {
  const { env } = await setup();
  try {
    let checks = 0;
    env.deps.recovery = { permit: async () => ({ check: async () => { if (++checks === 3) throw new Error('configuration read failed'); return true; } }) };
    await runPendingJobs(env.deps);
    const job = await env.deps.db.getFirstAsync<{ state: string; attempts: number; locked_at: number | null }>('SELECT state,attempts,locked_at FROM ai_jobs');
    assert.deepEqual({ ...job }, { state: 'queued', attempts: 0, locked_at: null });
    assert.equal(env.calls.length, 0);
    assert.equal((await env.deps.db.getFirstAsync<{ remaining_requests: number }>('SELECT remaining_requests FROM job_cost_consents'))!.remaining_requests, 3);
    assert.equal((await env.deps.db.getFirstAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts'))!.outcome, 'not_sent');
  } finally { env.cleanup(); }
});

test('unexpected failure after sending marks uncertain delivery without refund or waiting for lease expiry', async () => {
  const { env } = await setup();
  try {
    const transaction = env.deps.db.transaction;
    let failWrite = false;
    env.deps.db.transaction = async task => { if (failWrite) { failWrite = false; throw new Error('local write failed'); } return transaction(task); };
    env.setResponder(async () => {
      failWrite = true;
      const response = JSON.parse(okCompletion(VALID_RECOGNITION).body);
      response.choices[0].finish_reason = 'length';
      return { status: 200, body: JSON.stringify(response) };
    });
    await runPendingJobs(env.deps);
    const job = await env.deps.db.getFirstAsync<{ state: string; locked_at: number | null }>('SELECT state,locked_at FROM ai_jobs');
    assert.equal(job!.state, 'queued'); assert.equal(job!.locked_at, null);
    const consent = await env.deps.db.getFirstAsync<{ state: string; remaining_requests: number }>('SELECT state,remaining_requests FROM job_cost_consents');
    assert.equal(consent!.state, 'delivery_uncertain'); assert.equal(consent!.remaining_requests, 2);
    assert.equal(env.calls.length, 1);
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
