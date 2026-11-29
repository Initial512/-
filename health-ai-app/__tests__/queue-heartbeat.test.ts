import test from 'node:test';
import assert from 'node:assert/strict';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { PROCESSING_LEASE_MS } from '../src/domain/jobs/jobPolicy.ts';
import { authorizeJobs, cancelMeal, hasInterruptedJobs } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

type Env = Awaited<ReturnType<typeof makeEnv>>;

async function savePhoto(env: Env) {
  return submitPhoto(env.deps, {
    clientOpId: 'heartbeat-photo',
    sourceUri: await writeFakePhoto(env.srcDir, 'heartbeat.jpg'),
    captureSource: 'camera',
    width: 10,
    height: 10,
  });
}

test('本机心跳跳过空队列和仍在等待用户发起的任务', async () => {
  const env = await makeEnv();
  try {
    const { db } = env.deps;
    const now = env.clock.t;
    assert.equal(await hasInterruptedJobs(db, now), false);
    const { jobId } = await savePhoto(env);
    assert.equal(await hasInterruptedJobs(db, now), false);
    await authorizeJobs(db, [jobId!], 'synthetic-legacy-owner', now, 'manual');
    const retryAt = now + 60_000;
    assert.equal(await hasInterruptedJobs(db, now), false);
    await db.runAsync("UPDATE ai_jobs SET state='retry_wait', next_attempt_at=? WHERE id=?", [retryAt, jobId!]);
    assert.equal(await hasInterruptedJobs(db, retryAt), false);
    await runPendingJobs(env.deps, { trigger: 'due_check', localOnly: true });
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('本机心跳恢复超过租约的在途任务，并排除已删餐食和托管请求', async () => {
  const env = await makeEnv();
  try {
    const { db } = env.deps;
    const { jobId, mealId } = await savePhoto(env);
    const now = env.clock.t;
    const stale = now + PROCESSING_LEASE_MS + 1;
    await db.runAsync("UPDATE ai_jobs SET state='processing', locked_at=? WHERE id=?", [now, jobId!]);
    assert.equal(await hasInterruptedJobs(db, now), false);
    assert.equal(await hasInterruptedJobs(db, stale), true);
    const operation = 'ai_gateway_operation:' + jobId;
    await db.runAsync('INSERT INTO app_settings(key,value) VALUES (?,?)', [operation, String(now)]);
    assert.equal(await hasInterruptedJobs(db, stale), false);
    await db.runAsync('DELETE FROM app_settings WHERE key=?', [operation]);
    await cancelMeal(db, mealId, stale);
    assert.equal(await hasInterruptedJobs(db, stale), false);
  } finally { env.cleanup(); }
});
