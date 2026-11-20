import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AccountError } from '../src/application/accounts/api.ts';
import { createVisionGateway } from '../src/application/accounts/visionGateway.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { UPLOAD_MAX_BASE64_CHARS } from '../src/infrastructure/deepseek/config.ts';
import { makeEnv, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('lost vision submission response resumes by operation ID after SQLite reopens', async () => {
  const env = await makeEnv();
  let reopened: Awaited<ReturnType<typeof openNodeDb>> | undefined;
  let operation: string | undefined;
  let reads = 0;
  let submissions = 0;
  const identity = randomUUID();
  const abort = new AbortController();
  const hash = async (base64: string) => createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');
  const visionGateway = createVisionGateway(() => identity, hash, async (path, raw, method) => {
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
    env.nodeDb.close();

    reopened = await openNodeDb(env.dbPath);
    const resumed = { ...deps, db: reopened.db };
    assert.equal((await runPendingJobs(resumed, { localOnly: true, trigger: 'app_start' })).completed, 1);
    await runPendingJobs(resumed, { targetJobId: job.id, trigger: 'manual' });
    assert.equal((await reopened.db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM food_items'))?.n, 1);
    assert.equal(reads, 1);
    assert.equal(submissions, 1);
    assert.equal(env.calls.length, 0);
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
    let hashes = 0;
    const gateway = createVisionGateway(() => 'synthetic-account', async base64 => {
      hashes++;
      return createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');
    }, async () => {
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
        return { base64, width: 1280, height: 960 };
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
      assert.equal(hashes, scenario === 'oversize' ? 0 : 1);
      const job = await deps.db.getFirstAsync<{ last_error_class: string }>('SELECT last_error_class FROM ai_jobs WHERE id=?', [meal.jobId]);
      assert.equal(job?.last_error_class, scenario === 'oversize' ? 'payload_too_large' : 'cancelled');
    } finally {
      env.cleanup();
    }
  }
});
