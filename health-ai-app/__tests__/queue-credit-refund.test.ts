import assert from 'node:assert/strict';
import test from 'node:test';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import {
  authorizeJobs,
  claimNextJob,
  listActiveMeals,
  markDeliveryUncertain,
  markRequestNotSent,
  releaseReservedRequest,
  reserveRequest,
} from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function verifiedKey(env: Awaited<ReturnType<typeof makeEnv>>): Promise<string> {
  env.enableAi();
  return (await env.deps.visionGateway?.identity())!;
}

async function createPhoto(env: Awaited<ReturnType<typeof makeEnv>>, opId: string, consent: boolean) {
  const meal = await submitPhoto(env.deps, {
    clientOpId: opId,
    sourceUri: await writeFakePhoto(env.srcDir, `${opId}.jpg`),
    captureSource: 'camera',
    width: 10,
    height: 10,
  });
  if (consent) await authorizeJobs(env.deps.db, [meal.jobId!], env.deps.visionGateway!.identity()!, env.clock.t, 'manual');
  return meal;
}

test('reserved credit is released once and is capped at the authorized allowance', async () => {
  const env = await makeEnv();
  try {
    const instance = await verifiedKey(env);
    await createPhoto(env, 'refund-cap', true);
    const { job_id: jobId } = (await listActiveMeals(env.deps.db))[0]!;
    assert.ok(await claimNextJob(env.deps.db, env.clock.t, instance, true));
    assert.equal(await reserveRequest(env.deps.db, jobId, instance, env.clock.t, true), true);
    assert.equal((await env.deps.db.getFirstAsync<{ remaining_requests: number }>(
      'SELECT remaining_requests FROM job_cost_consents WHERE job_id=?', [jobId],
    ))?.remaining_requests, 2);

    // A repeated return must not exceed the original grant, even at the upper boundary.
    await env.deps.db.runAsync('UPDATE job_cost_consents SET remaining_requests=allowed_requests WHERE job_id=?', [jobId]);
    let first = false;
    let second = false;
    await env.deps.db.transaction(async (tx) => { first = await releaseReservedRequest(tx, jobId, env.clock.t); });
    await env.deps.db.transaction(async (tx) => { second = await releaseReservedRequest(tx, jobId, env.clock.t + 1); });
    assert.equal(first, true);
    assert.equal(second, false, 'the same reservation cannot be returned twice');
    const consent = await env.deps.db.getFirstAsync<{ remaining_requests: number; allowed_requests: number }>(
      'SELECT remaining_requests, allowed_requests FROM job_cost_consents WHERE job_id=?', [jobId],
    );
    assert.equal(consent?.remaining_requests, 3);
    assert.equal(consent?.allowed_requests, 3);
    assert.deepEqual((await env.deps.db.getAllAsync<{ outcome: string }>(
      'SELECT outcome FROM job_request_attempts WHERE job_id=? ORDER BY id', [jobId],
    )).map((row) => row.outcome), ['not_sent']);
  } finally { env.cleanup(); }
});

test('markRequestNotSent stops the job and a repeated call cannot refund again', async () => {
  const env = await makeEnv();
  try {
    const instance = await verifiedKey(env);
    await createPhoto(env, 'refund-terminal', true);
    const { job_id: jobId } = (await listActiveMeals(env.deps.db))[0]!;
    assert.ok(await claimNextJob(env.deps.db, env.clock.t, instance, true));
    assert.equal(await reserveRequest(env.deps.db, jobId, instance, env.clock.t, true), true);

    await markRequestNotSent(env.deps.db, jobId, env.clock.t, 'mock blocked before fetch');
    await markRequestNotSent(env.deps.db, jobId, env.clock.t + 1, 'duplicate notification');
    const job = await env.deps.db.getFirstAsync<{ state: string; attempts: number }>(
      'SELECT state, attempts FROM ai_jobs WHERE id=?', [jobId],
    );
    assert.equal(job?.state, 'failed_final');
    assert.equal(job?.attempts, 0);
    const consent = await env.deps.db.getFirstAsync<{ remaining_requests: number; state: string }>(
      'SELECT remaining_requests, state FROM job_cost_consents WHERE job_id=?', [jobId],
    );
    assert.equal(consent?.remaining_requests, 3);
    assert.equal(consent?.state, 'granted');
    assert.deepEqual((await env.deps.db.getAllAsync<{ outcome: string }>(
      'SELECT outcome FROM job_request_attempts WHERE job_id=? ORDER BY id', [jobId],
    )).map((row) => row.outcome), ['not_sent']);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('delivery uncertainty keeps the reservation billed and automatic triggers do not retry', async () => {
  const env = await makeEnv();
  try {
    const instance = await verifiedKey(env);
    await createPhoto(env, 'uncertain-no-refund', true);
    const { job_id: jobId } = (await listActiveMeals(env.deps.db))[0]!;
    assert.ok(await claimNextJob(env.deps.db, env.clock.t, instance, true));
    assert.equal(await reserveRequest(env.deps.db, jobId, instance, env.clock.t, true), true);
    await markDeliveryUncertain(env.deps.db, jobId, env.clock.t + 1);

    for (const trigger of ['app_start', 'app_resume', 'network_restored', 'due_check']) {
      const result = await runPendingJobs(env.deps, { trigger });
      assert.equal(result.processed, 0, `${trigger} does not retry an uncertain request`);
    }
    const consent = await env.deps.db.getFirstAsync<{ remaining_requests: number; state: string }>(
      'SELECT remaining_requests, state FROM job_cost_consents WHERE job_id=?', [jobId],
    );
    assert.equal(consent?.remaining_requests, 2);
    assert.equal(consent?.state, 'delivery_uncertain');
    assert.equal((await env.deps.db.getFirstAsync<{ outcome: string }>(
      'SELECT outcome FROM job_request_attempts WHERE job_id=?', [jobId],
    ))?.outcome, 'delivery_uncertain');
    assert.equal((await env.deps.db.getFirstAsync<{ state: string }>(
      'SELECT state FROM ai_jobs WHERE id=?', [jobId],
    ))?.state, 'queued');
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('a photo saved without an account remains queued and local until the user selects it and grants cost consent', async () => {
  const env = await makeEnv();
  try {
    const created = await createPhoto(env, 'no-key-then-key', false);
    const job = await env.deps.db.getFirstAsync<{ id: string; state: string; relative_path: string }>(
      `SELECT j.id, j.state, p.relative_path FROM ai_jobs j JOIN meal_photos p ON p.id=j.photo_id WHERE j.meal_id=?`,
      [created.mealId],
    );
    assert.ok(job);
    assert.equal(job.state, 'queued');
    assert.equal(await env.deps.files.exists(job.relative_path), true, 'the photo is already persisted locally');
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM job_cost_consents WHERE job_id=?', [job.id],
    ))?.n, 0);
    assert.equal(env.calls.length, 0);

    const instance = await verifiedKey(env);
    for (const trigger of ['app_start', 'app_resume', 'network_restored', 'due_check']) {
      const result = await runPendingJobs(env.deps, { trigger });
      assert.equal(result.processed, 0, `signing in alone does not resume the job on ${trigger}`);
    }
    assert.equal((await env.deps.db.getFirstAsync<{ state: string }>(
      'SELECT state FROM ai_jobs WHERE id=?', [job.id],
    ))?.state, 'queued');
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM job_cost_consents WHERE job_id=?', [job.id],
    ))?.n, 0);
    assert.equal(env.calls.length, 0);

    assert.equal(await authorizeJobs(env.deps.db, [job.id], instance, env.clock.t, 'manual'), 1);
    const consent = await env.deps.db.getFirstAsync<{ state: string; source: string; key_instance_id: string }>(
      'SELECT c.state, c.source, c.key_instance_id FROM job_cost_consents c WHERE c.job_id=?', [job.id],
    );
    assert.equal(consent?.state, 'granted');
    assert.equal(consent?.source, 'manual');
    assert.equal(consent?.key_instance_id, instance);
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: job.id })).completed, 1);
    assert.equal(env.calls.length, 1, 'only the explicit selection and authorization reach the mock transport');
  } finally { env.cleanup(); }
});
