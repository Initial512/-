import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createVisionGateway } from '../src/application/accounts/visionGateway.ts';
import { runPendingJobs, type RunSummary } from '../src/application/jobRunner.ts';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { registerQueuedUpload } from '../src/application/queuedUpload.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { cachedPreparedImage, clearPreparedImageCache, prepareCachedImage } from '../src/infrastructure/photos/preparedImageCache.ts';
import { makeEnv, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function until(check: () => boolean, description: string) {
  const deadline = Date.now() + 2000;
  while (!check() && Date.now() < deadline) await sleep(5);
  assert.ok(check(), description);
}

async function cameraQueue(t: TestContext) {
  const env = await makeEnv();
  const labels = new Map<string, string>();
  const pauses = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>();
  const polls: string[] = [];
  const rejectedResults = new Set<string>();
  const preparing: string[] = [];
  const prepared: string[] = [];
  const failed: string[] = [];
  const renderPauses = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>();
  const failOnce = new Set<string>();
  const posts: { jobId: string; bytes: string; owner: string }[] = [];
  const runs: Promise<RunSummary>[] = [];
  let owner = 'account-a';
  const succeeded = { state: 'succeeded', result: { content: VALID_RECOGNITION } };
  const deps = {
    ...env.deps,
    newId: randomUUID,
    prepareImage: (uri: string) => prepareCachedImage(uri, async () => {
      const label = labels.get(uri);
      assert.ok(label);
      const bytes = `${label}:${owner}`;
      preparing.push(bytes);
      await renderPauses.get(label)?.promise;
      if (failOnce.delete(label)) {
        failed.push(bytes);
        throw new Error('transient image preparation failure');
      }
      prepared.push(bytes);
      return { base64: Buffer.from(bytes).toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex'), width: 1280, height: 960 };
    }),
    visionGateway: createVisionGateway(() => owner, async (path, payload, method, _signal, onHttpStart) => {
      if (method === 'POST') {
        assert.equal(path, '/v1/ai/recognitions');
        const { operation_id: jobId, image } = payload as { operation_id: string; image: { base64: string; sha256: string } };
        const bytes = Buffer.from(image.base64, 'base64').toString();
        assert.equal(image.sha256, createHash('sha256').update(bytes).digest('hex'));
        posts.push({ jobId, bytes, owner });
        onHttpStart?.();
        if (rejectedResults.has(jobId)) return { state: 'failed' };
        return pauses.has(jobId) ? { state: 'accepted' } : succeeded;
      }
      const jobId = path.split('/').at(-1)!;
      polls.push(jobId);
      await pauses.get(jobId)?.promise;
      return succeeded;
    }),
  };
  t.after(async () => {
    for (const pause of [...pauses.values(), ...renderPauses.values()]) pause.resolve();
    await Promise.allSettled(runs);
    clearPreparedImageCache();
    env.cleanup();
  });

  async function shoot(label: string, options: { pauseResult?: boolean; failResult?: boolean; retakeOf?: string } = {}) {
    const { pauseResult, failResult, retakeOf } = options;
    const meal = await submitPhoto(deps, {
      clientOpId: randomUUID(), sourceUri: await writeFakePhoto(env.srcDir, `${label}.jpg`),
      captureSource: 'camera', width: 2048, height: 1536,
      retake: retakeOf ? { oldMealId: retakeOf, mealType: null } : undefined,
    });
    assert.ok(meal.created && meal.jobId && meal.photoId && meal.relativePath);
    const { jobId, mealId, photoId, relativePath } = meal;
    assert.equal(await deps.files.exists(relativePath), true);
    labels.set(deps.files.toUri(relativePath), label);
    const pause = pauseResult ? Promise.withResolvers<void>() : undefined;
    if (pause) pauses.set(jobId, pause);
    if (failResult) rejectedResults.add(jobId);
    const release = registerQueuedUpload(deps, jobId, { mealId, photoId, relativePath });
    const done = runPendingJobs(deps, { targetJobId: jobId, trigger: 'manual' }).finally(release);
    runs.push(done);
    void done.catch(() => undefined);
    return { jobId, mealId, relativePath, uri: deps.files.toUri(relativePath), done, resume: () => pause?.resolve() };
  }
  return {
    shoot, posts, polls, preparing, prepared, failed, deps, failOnce,
    setOwner: (value: string) => { owner = value; },
    holdPreparation: (label: string) => {
      const pause = Promise.withResolvers<void>();
      renderPauses.set(label, pause);
      return () => pause.resolve();
    },
  };
}

test('B prepares its persisted upload JPEG while A is polling, and POSTs once after A settles', async t => {
  const queue = await cameraQueue(t);
  const a = await queue.shoot('A', { pauseResult: true });
  await until(() => queue.polls.includes(a.jobId), 'A is awaiting a controlled result');
  const b = await queue.shoot('B');
  await until(() => queue.prepared.includes('B:account-a'), 'B finishes preparing before A is released');
  assert.deepEqual(queue.posts.map(post => post.jobId), [a.jobId]);

  a.resume();
  assert.equal((await a.done).completed, 1);
  assert.equal((await b.done).completed, 1);
  assert.deepEqual(queue.posts.map(post => [post.jobId, post.bytes]), [[a.jobId, 'A:account-a'], [b.jobId, 'B:account-a']]);
  assert.deepEqual(queue.prepared, ['A:account-a', 'B:account-a']);
});

test('three saved photos prepare one ahead and POST in order exactly once', async t => {
  const queue = await cameraQueue(t);
  const a = await queue.shoot('A', { pauseResult: true });
  await until(() => queue.polls.includes(a.jobId), 'A result is held');
  const b = await queue.shoot('B', { pauseResult: true });
  await until(() => queue.prepared.includes('B:account-a'), 'B is prepared while A is in flight');
  const c = await queue.shoot('C');
  assert.deepEqual(queue.preparing, ['A:account-a', 'B:account-a']);
  assert.deepEqual(queue.posts.map(post => post.jobId), [a.jobId]);

  a.resume();
  await until(() => queue.polls.includes(b.jobId), 'B result is held');
  await until(() => queue.prepared.includes('C:account-a'), 'C is prepared while B is in flight');
  assert.deepEqual(queue.posts.map(post => post.jobId), [a.jobId, b.jobId]);
  b.resume();
  assert.deepEqual((await Promise.all([a.done, b.done, c.done])).map(run => run.completed), [1, 1, 1]);
  assert.deepEqual(queue.posts.map(post => [post.jobId, post.bytes]),
    [[a.jobId, 'A:account-a'], [b.jobId, 'B:account-a'], [c.jobId, 'C:account-a']]);
  assert.deepEqual(queue.preparing, ['A:account-a', 'B:account-a', 'C:account-a']);
});

test('cancelling B invalidates even a pre-render that finishes after the photo is deleted', async t => {
  const queue = await cameraQueue(t);
  const a = await queue.shoot('A', { pauseResult: true });
  await until(() => queue.polls.includes(a.jobId), 'A result is held');
  const finishB = queue.holdPreparation('B');
  const b = await queue.shoot('B');
  await until(() => queue.preparing.includes('B:account-a'), 'B render is already in progress');
  await deleteMeal(queue.deps, b.mealId);
  assert.equal(await queue.deps.files.exists(b.relativePath), false);

  const c = await queue.shoot('C');
  finishB();
  await until(() => queue.prepared.includes('B:account-a'), 'the old native render finishes late');
  assert.equal(cachedPreparedImage(b.uri), undefined);
  assert.deepEqual(queue.posts.map(post => post.jobId), [a.jobId]);

  a.resume();
  assert.equal((await a.done).completed, 1);
  await assert.rejects(b.done, /任务已变化/);
  assert.equal((await c.done).completed, 1);
  assert.deepEqual(queue.posts.map(post => [post.jobId, post.bytes]), [[a.jobId, 'A:account-a'], [c.jobId, 'C:account-a']]);
});

test('retaking a failed photo clears its warmed JPEG and uploads the replacement JPEG', async t => {
  const queue = await cameraQueue(t);
  const a = await queue.shoot('A', { pauseResult: true });
  await until(() => queue.polls.includes(a.jobId), 'A result is held');
  const b = await queue.shoot('B', { failResult: true });
  await until(() => queue.prepared.includes('B:account-a'), 'B is prepared before the gateway result');
  a.resume();
  assert.equal((await a.done).completed, 1);
  assert.equal((await b.done).failed, 1);
  assert.ok(cachedPreparedImage(b.uri));

  const retake = await queue.shoot('B-retake', { retakeOf: b.mealId });
  assert.equal(await queue.deps.files.exists(b.relativePath), false);
  assert.equal(cachedPreparedImage(b.uri), undefined);
  assert.equal((await retake.done).completed, 1);
  assert.deepEqual(queue.prepared, ['A:account-a', 'B:account-a', 'B-retake:account-a']);
  assert.deepEqual(queue.posts.map(post => [post.jobId, post.bytes]),
    [[a.jobId, 'A:account-a'], [b.jobId, 'B:account-a'], [retake.jobId, 'B-retake:account-a']]);
});

test('switching the gateway identity discards the queued image even at the same URI', async t => {
  const queue = await cameraQueue(t);
  const a = await queue.shoot('A', { pauseResult: true });
  await until(() => queue.polls.includes(a.jobId), 'A result is held');
  const b = await queue.shoot('B');
  await until(() => queue.prepared.includes('B:account-a'), 'B cached an upload under the first identity');
  queue.setOwner('account-b');
  a.resume();

  assert.equal((await a.done).completed, 0);
  assert.equal((await b.done).completed, 1);
  assert.deepEqual(queue.prepared, ['A:account-a', 'B:account-a', 'B:account-b']);
  assert.deepEqual(queue.posts, [
    { jobId: a.jobId, bytes: 'A:account-a', owner: 'account-a' },
    { jobId: b.jobId, bytes: 'B:account-b', owner: 'account-b' },
  ]);
});

test('a failed speculative render retries via normal preparation only at dequeue', async t => {
  const queue = await cameraQueue(t);
  const a = await queue.shoot('A', { pauseResult: true });
  await until(() => queue.polls.includes(a.jobId), 'A result is held');
  queue.failOnce.add('B');
  const b = await queue.shoot('B');
  await until(() => queue.failed.includes('B:account-a'), 'B failed speculative preparation');
  assert.deepEqual(queue.preparing, ['A:account-a', 'B:account-a']);
  assert.deepEqual(queue.posts.map(post => post.jobId), [a.jobId]);

  a.resume();
  assert.equal((await a.done).completed, 1);
  assert.equal((await b.done).completed, 1);
  assert.deepEqual(queue.preparing, ['A:account-a', 'B:account-a', 'B:account-a']);
  assert.deepEqual(queue.prepared, ['A:account-a', 'B:account-a']);
  assert.deepEqual(queue.posts.map(post => post.jobId), [a.jobId, b.jobId]);
});
