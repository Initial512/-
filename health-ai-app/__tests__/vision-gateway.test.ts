import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AccountError } from '../src/application/accounts/api.ts';
import { createVisionGateway } from '../src/application/accounts/visionGateway.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { UPLOAD_MAX_BASE64_CHARS } from '../src/infrastructure/deepseek/config.ts';
import { makeEnv, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('cold app_start resumes a persisted managed operation without new POST, consent or reservation', async () => {
  const env = await makeEnv();
  let reopened: Awaited<ReturnType<typeof openNodeDb>> | undefined;
  let operation: string | undefined;
  let reads = 0;
  let submissions = 0;
  const owner = randomUUID();
  let identity: string = owner;
  const abort = new AbortController();
  const hash = async (base64: string) => createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');
  const visionGateway = createVisionGateway(() => identity, async (path, raw, method) => {
    if (method === 'POST') {
      assert.equal(path, '/v1/ai/recognitions');
      submissions++;
      const body = raw as { operation_id: string; image: { base64: string; sha256: string } };
      operation = body.operation_id;
      assert.equal(body.image.sha256, await hash(body.image.base64));
      abort.abort();
      throw new AccountError(0, 'network_error');
    }
    assert.equal(path, '/v1/ai/operations/' + operation);
    reads++;
    return { state: 'succeeded', result: { content: VALID_RECOGNITION } };
  });
  const deps = { ...env.deps, newId: randomUUID, visionGateway };
  try {
    const meal = await submitPhoto(deps, {
      clientOpId: randomUUID(), sourceUri: await writeFakePhoto(env.srcDir, 'synthetic.jpg'),
      captureSource: 'library', width: 1280, height: 960,
    });
    const job = await deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [meal.mealId]);
    assert.ok(job);
    await runPendingJobs(deps, { targetJobId: job.id, trigger: 'manual', signal: abort.signal });
    assert.equal(operation, job.id);
    assert.equal(reads, 0);
    const budget = () => reopened!.db.getFirstAsync<{ consents: number; attempts: number; reserved: number; operations: number }>(
      `SELECT (SELECT COUNT(*) FROM job_cost_consents) AS consents,
        (SELECT COUNT(*) FROM job_request_attempts) AS attempts,
        (SELECT COALESCE(SUM(allowed_requests-remaining_requests),0) FROM job_cost_consents) AS reserved,
        (SELECT COUNT(*) FROM app_settings WHERE key LIKE 'ai_gateway_operation:%') AS operations`);
    env.nodeDb.close();

    reopened = await openNodeDb(env.dbPath);
    const beforeRecovery = await budget();
    const resumed = { ...deps, db: reopened.db, recovery: { permit: async (trigger: string) =>
      trigger === 'manual' ? { check: async () => true } : null } };
    env.online.v = false;
    assert.equal((await runPendingJobs(resumed, { localOnly: true, trigger: 'app_start' })).stopReason, 'offline');
    env.online.v = true;
    identity = '';
    assert.equal((await runPendingJobs(resumed, { localOnly: true, trigger: 'app_start' })).stopReason, 'sign_in');
    identity = owner;
    const cancelled = new AbortController(); cancelled.abort();
    assert.equal((await runPendingJobs(resumed, { localOnly: true, trigger: 'app_start', signal: cancelled.signal })).stopReason, 'cancelled');
    const background = new AbortController();
    let notifyWatching!: () => void;
    const watching = new Promise<void>(resolve => { notifyWatching = resolve; });
    const backgroundRun = runPendingJobs({ ...resumed, pollingActivity: { isActive: () => false,
      subscribe: () => { notifyWatching(); return () => {}; } } },
      { localOnly: true, trigger: 'app_start', signal: background.signal });
    await watching;
    background.abort();
    assert.equal((await backgroundRun).completed, 0);
    assert.equal(reads, 0, 'offline, account mismatch, cancellation and background must not issue GET');
    assert.equal((await runPendingJobs(resumed, { localOnly: true, trigger: 'app_start' })).completed, 1);
    await runPendingJobs(resumed, { targetJobId: job.id, trigger: 'manual' });
    assert.equal((await reopened.db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM food_items'))?.n, 1);
    assert.equal((await reopened.db.getFirstAsync<{ latency_ms: number | null }>('SELECT latency_ms FROM ai_jobs WHERE id=?', [job.id]))?.latency_ms, null);
    assert.equal(reads, 1);
    assert.equal(submissions, 1);
    assert.deepEqual(await budget(), beforeRecovery);
    assert.equal(env.calls.length, 0);

    const unsubmitted = await submitPhoto(resumed, {
      clientOpId: randomUUID(), sourceUri: await writeFakePhoto(env.srcDir, 'unsubmitted.jpg'),
      captureSource: 'camera', width: 1280, height: 960,
    });
    const beforeBlockedSubmit = await budget();
    assert.equal((await runPendingJobs(resumed, { targetJobId: unsubmitted.jobId, trigger: 'app_start' })).stopReason, 'configuration_unknown');
    assert.equal(submissions, 1);
    assert.deepEqual(await budget(), beforeBlockedSubmit);
  } finally {
    reopened?.close();
    env.cleanup();
  }
});

test('托管识别准备期间取消，或图片超过上传上限时，不提交网关任务', async () => {
  for (const scenario of ['cancelled', 'oversize'] as const) {
    const env = await makeEnv();
    const controller = new AbortController();
    let submissions = 0;
    const gateway = createVisionGateway(() => 'synthetic-account', async () => {
      submissions++;
      throw new Error('unexpected gateway call');
    });
    const deps = {
      ...env.deps,
      newId: randomUUID,
      visionGateway: gateway,
      prepareImage: async () => {
        if (scenario === 'cancelled') controller.abort();
        const base64 = scenario === 'oversize' ? 'A'.repeat(UPLOAD_MAX_BASE64_CHARS + 4) : '/9j/2Q==';
        return { base64, sha256: '0'.repeat(64), width: 1280, height: 960 };
      },
    };
    try {
      const meal = await submitPhoto(deps, {
        clientOpId: randomUUID(), sourceUri: await writeFakePhoto(env.srcDir, 'synthetic.jpg'),
        captureSource: 'library', width: 1280, height: 960,
      });
      assert.ok(meal.jobId);
      await runPendingJobs(deps, { targetJobId: meal.jobId, trigger: 'manual', signal: controller.signal });
      assert.equal(submissions, 0, scenario);
      const job = await deps.db.getFirstAsync<{ last_error_class: string }>('SELECT last_error_class FROM ai_jobs WHERE id=?', [meal.jobId]);
      assert.equal(job?.last_error_class, scenario === 'oversize' ? 'payload_too_large' : 'cancelled');
    } finally {
      env.cleanup();
    }
  }
});
