import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { CURRENT_AGREEMENTS } from '../src/application/accounts/agreements.ts';
import { createAccountHttp } from '../src/application/accounts/api.ts';
import { AccountSession } from '../src/application/accounts/session.ts';
import { createVisionGateway } from '../src/application/accounts/visionGateway.ts';
import { clearAllData } from '../src/application/clearData.ts';
import { runPendingJobs, type RunSummary } from '../src/application/jobRunner.ts';
import { registerQueuedUpload } from '../src/application/queuedUpload.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { cachedPreparedImage, clearPreparedImageCache, prepareCachedImage } from '../src/infrastructure/photos/preparedImageCache.ts';
import { makeEnv, VALID_RECOGNITION } from './helpers/nodeAdapters.ts';

const photoFixture = fileURLToPath(new URL('./fixtures/meal-benchmark/two-dumplings.jpg', import.meta.url));
type Shot = 'A' | 'B';

async function cameraFixture(t: TestContext, holdBWrite = false) {
  const env = await makeEnv();
  const events: string[] = [];
  const posts: Shot[] = [];
  const requests: { method: string; operationId: string; idempotencyKey?: string | null }[] = [];
  const byUri = new Map<string, Shot>();
  const byJob = new Map<string, Shot>();
  const runs: Promise<RunSummary>[] = [];
  const renders: Promise<unknown>[] = [];
  const gates = {
    refreshStarted: Promise.withResolvers<void>(),
    refresh: Promise.withResolvers<void>(),
    aPosted: Promise.withResolvers<void>(),
    aPostResponse: Promise.withResolvers<void>(),
    aLookingUp: Promise.withResolvers<void>(),
    aResult: Promise.withResolvers<void>(),
    aResultReturned: Promise.withResolvers<void>(),
    bRead: Promise.withResolvers<void>(),
    bWrite: Promise.withResolvers<void>(),
    bPrepared: Promise.withResolvers<void>(),
  };
  t.after(async () => {
    for (const gate of [gates.refresh, gates.aPostResponse, gates.aResult, gates.bWrite]) gate.resolve();
    await Promise.allSettled(runs);
    await Promise.allSettled(renders);
    clearPreparedImageCache();
    env.cleanup();
    t.diagnostic(JSON.stringify(events));
  });
  const temp = join(env.root, 'upload-jpeg-cache');
  await mkdir(temp);
  const ownerId = 'queue-owner';
  const user = {
    id: ownerId, email: 'queue-owner@example.test', status: 'active',
    agreements: { ...CURRENT_AGREEMENTS, accepted_at: env.clock.t },
  };
  const tokens = (version: number) => Response.json({
    access_token: `fixture-access-${version}`, refresh_token: `fixture-refresh-${version}`, token_type: 'bearer', expires_in: 60,
  });
  const success = () => Response.json({ state: 'succeeded', result: { content: VALID_RECOGNITION } });
  let resultAtB: { state: string; foods: number } | undefined;
  const api = createAccountHttp('https://queue.example.test', async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === '/v1/auth/login') return tokens(1);
    if (path === '/v1/me') return Response.json(user);
    if (path === '/v1/auth/refresh') {
      events.push('refresh:start');
      gates.refreshStarted.resolve();
      await gates.refresh.promise;
      events.push('refresh:reply');
      return tokens(2);
    }
    if (path === '/v1/ai/recognitions' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { operation_id: string };
      const shot = byJob.get(body.operation_id);
      assert.ok(shot);
      assert.equal(new Headers(init.headers).get('Authorization'), `Bearer fixture-access-${env.clock.t > user.agreements.accepted_at ? 2 : 1}`);
      posts.push(shot);
      requests.push({ method: 'POST', operationId: body.operation_id, idempotencyKey: new Headers(init.headers).get('Idempotency-Key') });
      events.push(`${shot}:HTTP-POST`);
      if (shot === 'A') {
        gates.aPosted.resolve();
        await gates.aPostResponse.promise;
        events.push('A:POST-reply');
        return Response.json({ state: 'queued' });
      }
      // A separate SQLite reader sees only committed state, even if the POST
      // starts inside the runner's write transaction on its own connection.
      const reader = new DatabaseSync(env.dbPath, { readOnly: true });
      try {
        resultAtB = reader.prepare(`SELECT j.state, (SELECT count(*) FROM food_items f WHERE f.meal_id=j.meal_id) AS foods
          FROM ai_jobs j WHERE j.id=?`).get([...byJob].find(([, shotLabel]) => shotLabel === 'A')![0]) as typeof resultAtB;
        events.push(`B:sees-A-${resultAtB?.state}-with-${resultAtB?.foods}-food`);
      } finally { reader.close(); }
      return success();
    }
    assert.equal(init?.method, 'GET');
    const operationId = path.split('/').at(-1)!;
    assert.equal(byJob.get(operationId), 'A');
    requests.push({ method: 'GET', operationId });
    if (!posts.includes('A')) {
      events.push('A:lookup-missing');
      return Response.json({ error: { code: 'operation_not_found' } }, { status: 404 });
    }
    events.push('A:result-wait');
    gates.aLookingUp.resolve();
    await gates.aResult.promise;
    events.push('A:result-returned');
    gates.aResultReturned.resolve();
    return success();
  });
  const session = new AccountSession(api, env.secrets, env.deps.now);
  await session.login(user.email, 'synthetic-password');
  const deps = {
    ...env.deps,
    newId: randomUUID,
    visionGateway: createVisionGateway(
      () => session.state.user?.id === ownerId && session.state.phase === 'ready' ? ownerId : null,
      (path, body, method, signal, onHttpStart?: () => void) =>
        session.authorized(path, body, method, undefined, ownerId, signal, onHttpStart),
      true,
    ),
    prepareImage(uri: string) {
      const shot = byUri.get(uri);
      assert.ok(shot);
      const work = prepareCachedImage(uri, async () => {
        events.push(`${shot}:encode-start`);
        const source = await readFile(uri);
        events.push(`${shot}:source-read`);
        if (shot === 'B') {
          gates.bRead.resolve();
          if (holdBWrite) await gates.bWrite.promise;
        }
        const path = join(temp, `${shot}.jpg`);
        try {
          events.push(`${shot}:temp-write`);
          await writeFile(path, source);
          events.push(`${shot}:temp-written`);
          return { base64: source.toString('base64'), sha256: createHash('sha256').update(source).digest('hex'),
            width: 1280, height: 960 };
        } finally {
          await rm(path, { force: true });
          events.push(`${shot}:temp-removed`);
        }
      }).then(image => {
        if (cachedPreparedImage(uri) === image) events.push(`${shot}:cache-write`);
        events.push(`${shot}:prepared`);
        if (shot === 'B') gates.bPrepared.resolve();
        return image;
      });
      renders.push(work);
      return work;
    },
  };
  async function shoot(shot: Shot, signal?: AbortSignal) {
    const meal = await submitPhoto(deps, { clientOpId: randomUUID(), sourceUri: photoFixture,
      captureSource: 'camera', width: 1280, height: 960 });
    assert.ok(meal.created && meal.jobId && meal.photoId && meal.relativePath);
    const uri = deps.files.toUri(meal.relativePath);
    byJob.set(meal.jobId, shot);
    byUri.set(uri, shot);
    events.push(`${shot}:photo-saved`);
    const unregister = registerQueuedUpload(deps, meal.jobId, {
      mealId: meal.mealId, photoId: meal.photoId, relativePath: meal.relativePath,
    });
    const done = runPendingJobs(deps, { targetJobId: meal.jobId, trigger: 'manual', signal }).finally(unregister);
    runs.push(done);
    void done.catch(() => undefined);
    return { done, uri, jobId: meal.jobId };
  }
  async function ledger(jobId: string) {
    const row = await deps.db.getFirstAsync<{ state: string; attempts: number; remaining: number; operation: number }>(
      `SELECT j.state, j.attempts, c.remaining_requests AS remaining,
        EXISTS (SELECT 1 FROM app_settings WHERE key='ai_gateway_operation:'||j.id) AS operation
        FROM ai_jobs j JOIN job_cost_consents c ON c.job_id=j.id WHERE j.id=?`, [jobId]);
    assert.ok(row);
    const history = await deps.db.getAllAsync<{ outcome: string; finished_at: number | null }>(
      'SELECT outcome, finished_at FROM job_request_attempts WHERE job_id=? ORDER BY id', [jobId]);
    return { ...row, history: history.map(entry => ({ outcome: entry.outcome, finished: entry.finished_at !== null })) };
  }
  return {
    deps, events, posts, requests, gates, temp, shoot, ledger, stateAtB: () => resultAtB, expire: () => { env.clock.t += 60_000; },
    async finishRefresh() { gates.refresh.resolve(); await session.refresh(); await turn(); },
  };
}

test('queued camera prep waits for actual HTTP dispatch through a held credential refresh', { timeout: 8000 }, async t => {
  const f = await cameraFixture(t);
  f.expire();
  const a = await f.shoot('A');
  await f.gates.refreshStarted.promise;
  const b = await f.shoot('B');
  // Drain the enqueue microtask with the refresh response still held.
  await turn();
  const whileRefreshing = { posts: f.posts.length, bEncodes: f.events.filter(event => event === 'B:encode-start').length };
  f.events.push(`refresh:checkpoint-posts=${whileRefreshing.posts}-B-encodes=${whileRefreshing.bEncodes}`);
  f.gates.refresh.resolve();
  await f.gates.aPosted.promise;
  // The POST has reached the transport but still has no response.
  await f.gates.bPrepared.promise;
  assert.deepEqual(f.posts, ['A']);
  f.gates.aPostResponse.resolve();
  await f.gates.aLookingUp.promise;
  assert.deepEqual(f.posts, ['A']);
  f.gates.aResult.resolve();

  assert.deepEqual((await Promise.all([a.done, b.done])).map(run => run.completed), [1, 1]);
  assert.deepEqual(f.posts, ['A', 'B']);
  assert.equal(f.stateAtB()?.state, 'completed');
  assert.equal(f.stateAtB()?.foods, 1);
  assert.deepEqual(whileRefreshing, { posts: 0, bEncodes: 0 });
  const steps = ['refresh:start', 'refresh:reply', 'A:HTTP-POST', 'B:encode-start', 'B:prepared', 'A:POST-reply', 'A:result-returned', 'B:HTTP-POST'];
  assert.deepEqual(f.events.filter(event => steps.includes(event)), steps);
});

test('clearAllData drains an uncancellable queued JPEG before it reports success', { timeout: 8000 }, async t => {
  const f = await cameraFixture(t, true);
  const a = await f.shoot('A');
  f.gates.aPostResponse.resolve();
  await f.gates.aLookingUp.promise;
  const b = await f.shoot('B');
  await f.gates.bRead.promise;
  assert.ok(f.events.includes('B:source-read'));
  assert.ok(!f.events.includes('B:temp-write'));
  assert.deepEqual(f.posts, ['A']);

  let scanned = false;
  const listAllPhotos = f.deps.files.listAllPhotos;
  f.deps.files.listAllPhotos = async () => {
    if (!scanned) f.events.push('clear:scan');
    scanned = true;
    return listAllPhotos();
  };
  f.events.push('clear:start');
  const clearing = clearAllData(f.deps).then(() => { f.events.push('clear:success'); });
  // Let the active recognition and queued target drain while the native writer
  // remains held. If clear reaches its scan already, allow that path to finish.
  await Promise.all([a.done, b.done]);
  await turn();
  if (scanned) await clearing;

  f.gates.bWrite.resolve();
  await f.gates.bPrepared.promise;
  await clearing;
  f.gates.aResult.resolve();
  await f.gates.aResultReturned.promise;
  await turn();

  const afterClear = f.events.slice(f.events.indexOf('clear:success') + 1);
  const late = {
    tempWrites: afterClear.filter(event => event.endsWith(':temp-write')).length,
    cacheWrites: afterClear.filter(event => event.endsWith(':cache-write')).length,
    bPosts: afterClear.filter(event => event === 'B:HTTP-POST').length,
  };
  f.events.push(`after-clear:temp-writes=${late.tempWrites}-cache-writes=${late.cacheWrites}-B-POSTs=${late.bPosts}`);
  assert.deepEqual(f.posts, ['A']);
  assert.equal(cachedPreparedImage(a.uri), undefined);
  assert.equal(cachedPreparedImage(b.uri), undefined);
  assert.deepEqual(await readdir(f.temp), []);
  assert.deepEqual(await f.deps.files.listAllPhotos(), []);
  for (const table of ['meals', 'meal_photos', 'ai_jobs', 'food_items', 'job_cost_consents', 'job_request_attempts']) {
    assert.deepEqual(await f.deps.db.getAllAsync(`SELECT * FROM ${table}`), [], table);
  }
  assert.deepEqual(late, { tempWrites: 0, cacheWrites: 0, bPosts: 0 });
  assert.ok(f.events.indexOf('B:temp-removed') < f.events.indexOf('clear:success'));
});


test('cancelling A before the recognition POST refunds the reservation and allows the same operation ID to send once', { timeout: 8000 }, async t => {
  const f = await cameraFixture(t);
  f.expire();
  const controller = new AbortController();
  const a = await f.shoot('A', controller.signal);
  await f.gates.refreshStarted.promise;
  assert.deepEqual(f.requests, []);
  const reserved = await f.ledger(a.jobId);
  f.events.push(`before-cancel:${JSON.stringify(reserved)}`);
  assert.deepEqual(reserved, { state: 'processing', attempts: 1, remaining: 0, operation: 1,
    history: [{ outcome: 'reserved', finished: false }] });

  f.events.push('cancel:while-refreshing');
  controller.abort();
  assert.equal((await a.done).stopReason, 'cancelled');
  await f.finishRefresh();
  assert.deepEqual(f.requests, []);
  const cancelled = await f.ledger(a.jobId);
  f.events.push(`after-cancel:${JSON.stringify(cancelled)}`);

  // Automatic recovery cannot re-submit a refunded request.
  f.gates.aResult.resolve();
  await runPendingJobs(f.deps, { trigger: 'app_resume', timeoutMs: 100 });
  const automaticRequests = f.requests.slice();
  f.events.push(`auto-recovery:${JSON.stringify(automaticRequests)}`);
  f.events.push('manual-retry');
  f.gates.aPostResponse.resolve();
  const retry = await runPendingJobs(f.deps, { trigger: 'manual', targetJobId: a.jobId, timeoutMs: 1000 });
  const afterRetry = await f.ledger(a.jobId);
  f.events.push(`after-manual-retry:${JSON.stringify(afterRetry)}`);
  f.events.push(`requests:${JSON.stringify(f.requests)}`);

  assert.deepEqual(cancelled, { state: 'queued', attempts: 0, remaining: 1, operation: 0,
    history: [{ outcome: 'not_sent', finished: true }] });
  assert.deepEqual(automaticRequests, []);
  assert.equal(retry.completed, 1);
  assert.deepEqual(f.requests, [
    { method: 'POST', operationId: a.jobId, idempotencyKey: a.jobId }, { method: 'GET', operationId: a.jobId },
  ]);
  assert.deepEqual(afterRetry, { state: 'completed', attempts: 1, remaining: 0, operation: 1,
    history: [{ outcome: 'not_sent', finished: true }, { outcome: 'succeeded', finished: true }] });
});

for (const failure of ['cancelled', 'response-lost'] as const) {
  test(`A keeps its reservation after HTTP starts and the POST is ${failure}`, { timeout: 8000 }, async t => {
    const f = await cameraFixture(t);
    const controller = new AbortController();
    const a = await f.shoot('A', controller.signal);
    await f.gates.aPosted.promise;
    if (failure === 'cancelled') {
      f.events.push('cancel:after-HTTP');
      controller.abort();
    } else f.events.push('POST:response-lost');
    f.gates.aPostResponse.reject(new Error('synthetic response loss after HTTP'));
    if (failure === 'response-lost') {
      await f.gates.aLookingUp.promise;
      f.gates.aResult.reject(new Error('synthetic offline lookup'));
    }
    assert.equal((await a.done).stopReason, failure === 'cancelled' ? 'cancelled' : 'network_error');
    const stillReserved = await f.ledger(a.jobId);
    f.events.push(`after-interruption:${JSON.stringify(stillReserved)}`);
    assert.deepEqual(stillReserved, { state: 'processing', attempts: 1, remaining: 0, operation: 1,
      history: [{ outcome: 'reserved', finished: false }] });
    assert.equal(f.requests.length, failure === 'cancelled' ? 1 : 2);

    // Recovery may only read A's original operation, including after a lost GET response.
    f.gates.aResult = Promise.withResolvers<void>();
    f.gates.aResult.resolve();
    assert.equal((await runPendingJobs(f.deps, { trigger: 'manual', targetJobId: a.jobId })).completed, 1);
    const settled = await f.ledger(a.jobId);
    f.events.push(`after-lookup:${JSON.stringify(settled)}`);
    f.events.push(`requests:${JSON.stringify(f.requests)}`);
    assert.deepEqual(f.requests, [
      { method: 'POST', operationId: a.jobId, idempotencyKey: a.jobId },
      ...(failure === 'response-lost' ? [{ method: 'GET', operationId: a.jobId }] : []),
      { method: 'GET', operationId: a.jobId },
    ]);
    assert.deepEqual(settled, { state: 'completed', attempts: 1, remaining: 0, operation: 1,
      history: [{ outcome: 'succeeded', finished: true }] });
  });
}
