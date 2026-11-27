import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { AccountError, createAccountHttp } from '../src/application/accounts/api.ts';
import { classifyGatewayRejection, createVisionGateway } from '../src/application/accounts/visionGateway.ts';
import { waitForPoll } from '../src/application/gatewayPolling.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { readKeyStatus } from '../src/application/keySetup.ts';
import { askRecipeAssistant } from '../src/application/recipeAssistant.ts';
import { prepareStartupState } from '../src/application/startupQueries.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { describeAskFailure } from '../src/features/recipes/assistantCopy.ts';
import { errorCopy, retryAction } from '../src/features/meals/presentation.ts';
import { createRemoteRecipeCatalog } from '../src/infrastructure/recipes/remoteCatalog.ts';
import { makeEnv, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('server rejection codes are classified without guessing on ambiguous failures', () => {
  assert.equal(classifyGatewayRejection(new AccountError(401, 'request_failed')), 'sign_in');
  assert.equal(classifyGatewayRejection(new AccountError(403, 'account_inactive')), 'sign_in');
  assert.equal(classifyGatewayRejection(new AccountError(429, 'budget_exhausted')), 'quota');
  assert.equal(classifyGatewayRejection(new AccountError(429, 'rate_limited')), 'rate_limited');
  assert.equal(classifyGatewayRejection(new AccountError(503, 'dispatch_disabled')), 'service_unavailable');
  assert.equal(classifyGatewayRejection(new AccountError(403, 'real_vision_scope')), 'service_unavailable');
  // Continuous real AI: missing/expired reviewed policy or a disabled kind is a definite pre-queue refusal.
  assert.equal(classifyGatewayRejection(new AccountError(503, 'real_ai_disabled')), 'service_unavailable');
  assert.equal(classifyGatewayRejection(new AccountError(503, 'real_ai_kind_disabled')), 'service_unavailable');
  assert.equal(classifyGatewayRejection(new AccountError(503, 'budget_unconfigured')), 'service_unavailable');
  assert.equal(classifyGatewayRejection(new AccountError(422, 'invalid_params')), 'rejected');
  // Proxy/unknown 5xx and network loss may have reached the server: only reads may follow.
  assert.equal(classifyGatewayRejection(new AccountError(503, 'request_failed')), null);
  assert.equal(classifyGatewayRejection(new AccountError(503, 'server')), null);
  assert.equal(classifyGatewayRejection(new AccountError(0, 'network')), null);
  assert.equal(classifyGatewayRejection(new Error('x')), null);
});

test('account HTTP keeps only the stable server error code for AI routes', async () => {
  const op = randomUUID();
  const http = (status: number, body: string) => createAccountHttp('https://hk.example.com', (async () => new Response(body, { status })) as typeof fetch);
  await assert.rejects(http(429, JSON.stringify({ error: { code: 'budget_exhausted', message: 'ignored' } })).request('/v1/ai/recognitions', { operation_id: op }, 'token', 'POST'),
    (e: unknown) => e instanceof AccountError && e.status === 429 && e.code === 'budget_exhausted');
  await assert.rejects(http(503, '<html>bad gateway</html>').request('/v1/ai/operations/' + op, undefined, 'token', 'GET'),
    (e: unknown) => e instanceof AccountError && e.status === 503 && e.code === 'request_failed');
  await assert.rejects(http(503, JSON.stringify({ error: { code: 'Not A Code!' } })).request('/v1/ai/recipe-recommendations', { operation_id: op }, 'token', 'POST'),
    (e: unknown) => e instanceof AccountError && e.code === 'request_failed');
  await assert.rejects(http(409, '{}').request('/v1/auth/register', { email: 'a@example.com' }),
    (e: unknown) => e instanceof AccountError && e.code === 'email_in_use');
});

async function managedMeal(responses: ((method: string) => unknown)[]) {
  const env = await makeEnv();
  let identity = randomUUID();
  const log: string[] = [];
  let firstRequest!: () => void;
  const started = new Promise<void>(resolve => { firstRequest = resolve; });
  let step = 0;
  const visionGateway = createVisionGateway(() => identity, async (path, _body, method) => {
    firstRequest();
    log.push(`${method} ${path.startsWith('/v1/ai/operations/') ? 'lookup' : path}`);
    const next = responses[Math.min(step++, responses.length - 1)]!(method ?? 'GET');
    if (next instanceof Error) throw next;
    return next;
  });
  const deps = { ...env.deps, newId: randomUUID, visionGateway };
  const meal = await submitPhoto(deps, { clientOpId: randomUUID(), sourceUri: await writeFakePhoto(env.srcDir, 'synthetic.jpg'),
    captureSource: 'library', width: 1280, height: 960 });
  const job = (await deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [meal.mealId]))!;
  const row = () => deps.db.getFirstAsync<{ state: string; last_error_class: string | null; last_error_message: string | null }>(
    'SELECT state, last_error_class, last_error_message FROM ai_jobs WHERE id=?', [job.id]);
  return { env, deps, job, log, row, started, switchAccount: () => { identity = randomUUID(); } };
}

const turn = () => new Promise<void>(resolve => setImmediate(resolve));

function pollClock(t: TestContext, step = 250) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  return async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += step) {
      t.mock.timers.tick(Math.min(step, ms - elapsed));
      await turn();
    }
  };
}

function pollingActivity() {
  let active = true;
  const listeners = new Set<() => void>();
  return {
    isActive: () => active,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setActive: (value: boolean) => {
      active = value;
      listeners.forEach(listener => listener());
    },
    listenerCount: () => listeners.size,
  };
}

test('managed recognition pauses in background, then resumes the same operation after a network error', async t => {
  const advance = pollClock(t);
  const activity = pollingActivity();
  const m = await managedMeal([
    () => ({ state: 'queued' }), () => new AccountError(0, 'network'),
    () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } }),
  ]);
  try {
    m.deps.pollingActivity = activity;
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
    await m.started;
    activity.setActive(false);
    await advance(4_000);
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions']);
    activity.setActive(true);
    assert.equal((await run).stopReason, 'network_error');
    assert.equal(activity.listenerCount(), 0);
    assert.equal((await runPendingJobs(m.deps, { trigger: 'network_restored' })).completed, 1);
    await runPendingJobs(m.deps, { trigger: 'foreground' });
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'GET lookup', 'GET lookup']);
    assert.equal((await m.row())?.state, 'completed');
  } finally { m.env.cleanup(); }
});

test('managed recognition discovers success at 59s even with 100ms lookup latency', async t => {
  const advance = pollClock(t, 50);
  const m = await managedMeal([() => ({ state: 'queued' }), () => {
    const startedAt = Date.now();
    return new Promise(resolve => setTimeout(() => resolve(startedAt < 59_000 ? { state: 'queued' }
      : { state: 'succeeded', result: { content: VALID_RECOGNITION } }), 100));
  }]);
  try {
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
    await m.started;
    await turn();
    await advance(60_000);
    assert.equal((await run).completed, 1);
    assert.equal((await m.row())?.state, 'completed');
    assert.equal(m.log.filter(method => method.startsWith('POST')).length, 1);
    assert.equal(m.env.calls.length, 0);
  } finally { m.env.cleanup(); }
});

test('first recognition lookup resumed near the deadline cannot apply a late result', async t => {
  const advance = pollClock(t);
  const activity = pollingActivity();
  let finish!: (value: unknown) => void;
  const pending = new Promise(resolve => { finish = resolve; });
  const m = await managedMeal([() => ({ state: 'queued' }), () => pending]);
  try {
    m.deps.pollingActivity = activity;
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
    await m.started;
    activity.setActive(false);
    await turn();
    await advance(59_750);
    activity.setActive(true);
    await turn();
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'GET lookup']);
    await advance(250);
    assert.equal((await run).stopReason, 'network_error');
    finish({ state: 'succeeded', result: { content: VALID_RECOGNITION } });
    await turn();
    assert.equal((await m.row())?.state, 'processing');
  } finally { m.env.cleanup(); }
});

test('final recognition lookup cannot apply a result after cancellation, account switch or deadline', async t => {
  const advance = pollClock(t);
  for (const reason of ['cancelled', 'account', 'deadline'] as const) {
    let finish!: (value: unknown) => void;
    const finalResponse = new Promise(resolve => { finish = resolve; });
    const queued = () => ({ state: 'queued' });
    const m = await managedMeal([queued, queued, () => finalResponse]);
    const controller = new AbortController();
    try {
      const run = runPendingJobs(m.deps, { targetJobId: m.job.id, timeoutMs: 2_000, signal: controller.signal });
      await m.started;
      await turn();
      await advance(1_750);
      assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'GET lookup', 'GET lookup']);
      if (reason === 'cancelled') {
        await m.deps.db.runAsync("UPDATE ai_jobs SET state='cancelled' WHERE id=?", [m.job.id]);
        controller.abort();
      } else if (reason === 'account') {
        m.switchAccount();
        finish({ state: 'succeeded', result: { content: VALID_RECOGNITION } });
      } else {
        await advance(250);
      }
      const result = await Promise.race([run, turn().then(() => undefined)]);
      assert.equal(result?.stopReason, reason === 'cancelled' ? 'cancelled' : 'network_error');
      finish({ state: 'succeeded', result: { content: VALID_RECOGNITION } });
      await turn();
      assert.equal((await m.row())?.state, reason === 'cancelled' ? 'cancelled' : 'processing');
      if (reason === 'account') assert.equal((await m.row())?.last_error_message, null);
      assert.equal(m.log.length, 3);
      assert.equal(m.env.calls.length, 0);
    } finally { m.env.cleanup(); }
  }
});

test('aborting a polling wait clears its timer and detaches the abort listener', async t => {
  pollClock(t);
  const set = t.mock.method(globalThis, 'setTimeout');
  const clear = t.mock.method(globalThis, 'clearTimeout');
  const controller = new AbortController();
  const remove = t.mock.method(controller.signal, 'removeEventListener');
  const waiting = waitForPoll(750, controller.signal);
  assert.equal(set.mock.calls.length, 1);
  controller.abort();
  await waiting;
  assert.equal(clear.mock.calls[0]?.arguments[0], set.mock.calls[0]?.result);
  assert.equal(remove.mock.calls[0]?.arguments[0], 'abort');
});

test('managed recognition backs off repeated status, resets on change and stops on success', async t => {
  const advance = pollClock(t);
  const times: number[] = [];
  const record = (response: unknown) => () => { times.push(Date.now()); return response; };
  const queued = record({ state: 'queued' });
  const dispatching = record({ state: 'dispatching' });
  const m = await managedMeal([queued, queued, queued, queued, queued, dispatching,
    record({ state: 'succeeded', result: { content: VALID_RECOGNITION } })]);
  try {
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
    await m.started;
    await turn();
    await advance(15_000);
    assert.equal((await run).completed, 1);
    assert.deepEqual(times, [0, 750, 1_750, 3_250, 5_250, 8_250, 9_000]);
    assert.equal(m.env.calls.length, 0);
  } finally { m.env.cleanup(); }
});

test('managed recognition keeps the same timeout and stops polling when cancelled or on a network error', async t => {
  const advance = pollClock(t);
  for (const scenario of ['deadline', 'abort', 'cancelled', 'network', 'fresh_404'] as const) {
    const times: number[] = [];
    const start = Date.now();
    const m = await managedMeal([() => ({ state: 'queued' }), () => {
      times.push(Date.now() - start);
      if (scenario === 'network') return new AccountError(0, 'network');
      if (scenario === 'fresh_404') return new AccountError(404, 'not_found');
      return { state: scenario === 'cancelled' ? 'cancelled' : 'queued' };
    }]);
    try {
      const controller = new AbortController();
      const timeoutMs = scenario === 'deadline' ? 60_000 : 5_000;
      const run = runPendingJobs(m.deps, { targetJobId: m.job.id, timeoutMs, signal: controller.signal });
      let stopped = false;
      void run.then(() => { stopped = true; });
      await m.started;
      await turn();
      if (scenario === 'abort') {
        controller.abort();
        const result = await Promise.race([run, turn().then(() => undefined)]);
        assert.equal(result?.stopReason, 'cancelled');
      }
      await advance(timeoutMs - 1);
      if (scenario === 'deadline') assert.equal(stopped, false);
      await advance(1);
      assert.equal(stopped, true);
      const result = await run;
      assert.equal(result.stopReason, scenario === 'abort' ? 'cancelled' : scenario === 'cancelled' ? 'done' : 'network_error');
      assert.equal(result.failed, scenario === 'cancelled' ? 1 : 0);
      assert.deepEqual(times, {
        deadline: [750, 1_750, 3_250, 5_250, ...Array.from({ length: 18 }, (_, i) => 8_250 + i * 3_000)],
        abort: [], cancelled: [750], network: [750],
        fresh_404: [750, 1_500, 2_250, 3_000, 3_750, 4_500],
      }[scenario]);
      assert.equal(m.env.calls.length, 0);
    } finally { m.env.cleanup(); }
  }
});

test('managed recognition needs no personal DeepSeek Key: status, startup and a mock HTTPS-style submission', async () => {
  const m = await managedMeal([() => ({ state: 'queued' }), () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } })]);
  try {
    assert.equal((await m.deps.keys.status()).hasKey, false);
    assert.equal((await readKeyStatus(m.deps)).kind, 'verified');
    assert.equal((await prepareStartupState(m.deps)).hasKey, false);
    const summary = await runPendingJobs(m.deps, { targetJobId: m.job.id, trigger: 'manual' });
    assert.equal(summary.completed, 1);
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'GET lookup']);
    assert.equal(m.env.calls.length, 0, 'no direct DeepSeek transport');
  } finally { m.env.cleanup(); }
});

test('quota exhaustion fails once with a clear message, never polls, and a later manual retry reuses the same operation', async () => {
  const m = await managedMeal([
    () => new AccountError(429, 'budget_exhausted'),
    () => ({ state: 'queued' }),
    () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } }),
  ]);
  try {
    const first = await runPendingJobs(m.deps, { targetJobId: m.job.id, trigger: 'manual' });
    assert.equal(first.failed, 1);
    const failed = await m.row();
    assert.equal(failed?.state, 'failed_final');
    assert.equal(failed?.last_error_class, 'insufficient_balance');
    assert.match(failed?.last_error_message ?? '', /额度不足.*未提交/);
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions']);
    // No automatic resend on foreground/network triggers.
    await runPendingJobs(m.deps, { localOnly: true, trigger: 'app_foreground' });
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions']);
    const retry = await runPendingJobs(m.deps, { targetJobId: m.job.id, trigger: 'manual' });
    assert.equal(retry.completed, 1);
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'POST /v1/ai/recognitions', 'GET lookup']);
    assert.equal(m.env.calls.length, 0);
  } finally { m.env.cleanup(); }
});

test('sign-in, disabled service and rejected submissions are distinct definitive failures', async () => {
  for (const [error, errorClass, text] of [
    [new AccountError(401, 'auth'), 'auth', /重新登录/],
    [new AccountError(503, 'dispatch_disabled'), 'server', /服务暂不可用/],
    [new AccountError(429, 'rate_limited'), 'rate_limited', /太频繁/],
    [new AccountError(422, 'invalid_params'), 'bad_request', /未接受/],
  ] as const) {
    const m = await managedMeal([() => error]);
    try {
      await runPendingJobs(m.deps, { targetJobId: m.job.id, trigger: 'manual' });
      const row = await m.row();
      assert.equal(row?.state, 'failed_final');
      assert.equal(row?.last_error_class, errorClass);
      assert.match(row?.last_error_message ?? '', text);
      assert.doesNotMatch(row?.last_error_message ?? '', /Key|密钥/);
      assert.deepEqual(m.log, ['POST /v1/ai/recognitions']);
    } finally { m.env.cleanup(); }
  }
});

test('an ambiguous 5xx on submit is resolved by lookup, never by a second POST', async () => {
  const m = await managedMeal([() => new AccountError(502, 'request_failed'), () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } })]);
  try {
    assert.equal((await runPendingJobs(m.deps, { targetJobId: m.job.id, trigger: 'manual' })).completed, 1);
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'GET lookup']);
  } finally { m.env.cleanup(); }
});

test('managed recipe assistant reports quota, disabled service and pending results without Key guidance', async () => {
  const recipe = { id: 'r01010101', name: '清蒸豆腐', category: 'vegetable_dish', difficulty: 1, ingredients: ['豆腐'], alcoholic: false, cover_revision: 'a'.repeat(24), tutorial: '豆腐 200g' };
  for (const [recommend, lookup, kind] of [
    [() => { throw new AccountError(429, 'budget_exhausted'); }, null, 'quota'],
    [() => { throw new AccountError(503, 'dispatch_disabled'); }, null, 'service_unavailable'],
    [() => { throw new AccountError(401, 'auth'); }, null, 'sign_in'],
    [() => { throw new AccountError(0, 'network'); }, () => { throw new AccountError(0, 'network'); }, 'server_pending'],
  ] as const) {
    const env = await makeEnv();
    try {
      const catalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
        async () => Response.json({ catalog_version: 'release-1', recipes: [recipe] }));
      const lookups: string[] = [];
      const result = await askRecipeAssistant({ ...env.deps, recipeCatalog: catalog, visionGateway: {
        identity: () => 'account', submit: async () => { throw new Error('unexpected'); },
        recommend: async () => recommend(),
        lookup: async id => { lookups.push(id); if (!lookup) throw new Error('lookup not expected'); return lookup(); },
      } }, [], '晚餐');
      assert.equal(result.kind as string, kind);
      const notice = describeAskFailure(result as Parameters<typeof describeAskFailure>[0]);
      assert.equal(notice.action, undefined);
      assert.doesNotMatch(notice.text, /Key|密钥/);
      assert.equal(lookups.length, lookup ? 1 : 0);
      assert.equal(env.calls.length, 0);
    } finally { env.cleanup(); }
  }
});

test('offline managed recipe ask reports offline instead of sign_in even before session refresh', async () => {
  const env = await makeEnv();
  try {
    env.online.v = false;
    const catalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => false,
      async () => { throw new Error('unexpected network'); });
    const result = await askRecipeAssistant({ ...env.deps, recipeCatalog: catalog, visionGateway: {
      identity: () => null, submit: async () => { throw new Error('unexpected'); },
      recommend: async () => { throw new Error('unexpected'); },
      lookup: async () => { throw new Error('unexpected'); },
    } }, [], '晚餐');
    assert.deepEqual(result, { kind: 'offline' });
    if (result.kind === 'ok') throw new Error('expected offline');
    assert.equal(describeAskFailure(result).text, '暂时无法连接 AI，请稍后再试');
    assert.equal((await env.deps.db.getAllAsync('SELECT * FROM recipe_ai_requests')).length, 0);
  } finally { env.cleanup(); }
});

test('managed recipe polling has its own backoff and preserves success, failure, cancellation and timeout', async t => {
  const advance = pollClock(t);
  for (const scenario of ['success', 'failed', 'cancelled', 'network', 'abort', 'abort_post', 'deadline', 'background', 'background_abort', 'background_timeout', 'background_late', 'late'] as const) {
    const env = await makeEnv();
    const vision = scenario === 'success' ? await managedMeal([
      () => ({ state: 'queued' }), () => ({ state: 'queued' }),
      () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } }),
    ]) : null;
    try {
      const start = Date.now();
      const times: number[] = [];
      const activity = pollingActivity();
      const operations: string[] = [];
      let submitted!: () => void;
      const started = new Promise<void>(resolve => { submitted = resolve; });
      let losePostReply!: () => void;
      const postInFlight = new Promise<void>(resolve => { losePostReply = resolve; });
      const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
        async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
      const visionGateway = createVisionGateway(() => 'account', async (path, body, method) => {
        if (method === 'POST') {
          operations.push((body as { operation_id: string }).operation_id);
          submitted();
          if (scenario === 'abort_post') {
            await postInFlight;
            throw new AccountError(0, 'network');
          }
          return { state: 'queued' };
        }
        operations.push(path.split('/').at(-1)!);
        times.push(Date.now() - start);
        if (scenario === 'network') throw new AccountError(0, 'network');
        if (scenario === 'background_timeout' && times.length === 1) throw new AccountError(0, 'network');
        if (scenario === 'background_timeout' && times.length === 2) return { state: 'dispatching' };
        if (scenario === 'background_late') {
          return new Promise(resolve => setTimeout(() => resolve({
            state: 'succeeded', result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' },
          }), 500));
        }
        if (scenario === 'cancelled' || scenario === 'failed') return { state: scenario };
        if (scenario === 'success' && times.length === 6) return { state: 'dispatching' };
        if ((scenario === 'success' && times.length === 7) || scenario === 'background' || scenario === 'background_timeout'
          || (scenario === 'late' && Date.now() - start === 30_000)) {
          return { state: 'succeeded', result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' } };
        }
        return { state: 'queued' };
      });
      const controller = new AbortController();
      const run = askRecipeAssistant({ ...env.deps, recipeCatalog, visionGateway, pollingActivity: activity }, [], '晚餐', controller.signal);
      let stopped = false;
      void run.then(() => { stopped = true; });
      await started;
      const recognition = vision ? runPendingJobs(vision.deps, { targetJobId: vision.job.id }) : null;
      await vision?.started;
      await turn();
      if (scenario === 'abort' || scenario === 'abort_post') {
        controller.abort();
        if (scenario === 'abort_post') losePostReply();
        const result = await Promise.race([run, turn().then(() => undefined)]);
        assert.equal(result?.kind, 'server_pending');
      }
      if (scenario === 'background' || scenario === 'background_abort' || scenario === 'background_timeout') {
        activity.setActive(false);
        await advance(4_000);
        assert.deepEqual(times, []);
        if (scenario === 'background') activity.setActive(true);
        if (scenario === 'background_abort') controller.abort();
        await turn();
        assert.equal(activity.listenerCount(), scenario === 'background_timeout' ? 1 : 0);
      }
      if (scenario === 'background_late') {
        activity.setActive(false);
        await advance(29_750);
        activity.setActive(true);
        await turn();
        await advance(250);
      } else {
        await advance(29_999);
        if (scenario === 'deadline') assert.equal(stopped, false);
        await advance(1);
      }
      const result = await run;
      assert.equal(result.kind, ['success', 'background'].includes(scenario) ? 'ok'
        : scenario === 'failed' || scenario === 'cancelled' ? 'service_unavailable' : 'server_pending');
      const fullWait = [500, 1_500, 3_000, 5_000, ...Array.from({ length: 8 }, (_, i) => 8_000 + i * 3_000), 30_000];
      if (scenario === 'background_timeout') {
        assert.equal(result.kind, 'server_pending');
        assert.deepEqual(times, []);
        const recovered = result.resume!(controller.signal);
        activity.setActive(true);
        await turn();
        await advance(1_000);
        assert.equal((await recovered).kind, 'ok');
        assert.equal(activity.listenerCount(), 0);
        assert.deepEqual(operations, Array(4).fill(operations[0]));
        assert.equal((await env.deps.db.getFirstAsync<{ outcome: string }>(
          'SELECT outcome FROM recipe_ai_requests WHERE id=?', [operations[0]!]))?.outcome, 'succeeded');
      }
      if (scenario === 'background_late') {
        assert.equal(result.kind, 'server_pending');
        const recovered = result.resume!(controller.signal);
        await advance(250);
        assert.equal((await recovered).kind, 'ok');
        assert.deepEqual(operations, [operations[0], operations[0]]);
      }
      if (scenario === 'late' || scenario === 'deadline') {
        assert.equal(result.kind, 'server_pending');
        assert.equal(times.at(-1), 29_000);
        const recovered = result.resume!(controller.signal);
        await turn();
        if (scenario === 'deadline') controller.abort();
        assert.equal((await recovered).kind, scenario === 'late' ? 'ok' : 'server_pending');
      }
      assert.deepEqual(times, {
        background_timeout: [34_000, 34_500, 35_000],
        background_late: [29_750],
        background: [4_000], background_abort: [], late: fullWait,
        success: [500, 1_500, 3_000, 5_000, 8_000, 11_000, 11_500],
        failed: [500], cancelled: [500], network: [500], abort: [], abort_post: [],
        deadline: fullWait,
      }[scenario]);
      if (vision && recognition) {
        assert.equal((await recognition).completed, 1);
        assert.deepEqual(vision.log, ['POST /v1/ai/recognitions', 'GET lookup', 'GET lookup']);
        assert.equal(vision.env.calls.length, 0);
      }
      assert.equal(env.calls.length, 0);
    } finally { env.cleanup(); vision?.env.cleanup(); }
  }
});

test('managed recipe hands off an in-flight foreground GET at the deadline and persists only its own terminal result', async t => {
  const advance = pollClock(t);
  for (const terminal of ['succeeded', 'failed', 'cancelled', 'account_switch'] as const) {
    const env = await makeEnv();
    const controller = new AbortController();
    const requests: { method: string; id: string; elapsed: number }[] = [];
    const start = Date.now();
    let identity = 'account-a';
    let submitted!: () => void;
    let finishBoundary!: (value: unknown) => void;
    let finishTerminal!: (value: unknown) => void;
    const started = new Promise<void>(resolve => { submitted = resolve; });
    const boundaryReply = new Promise(resolve => { finishBoundary = resolve; });
    const terminalReply = new Promise(resolve => { finishTerminal = resolve; });
    const success = { state: 'succeeded', result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' } };
    const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
      async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
    const visionGateway = createVisionGateway(() => identity, async (path, body, method) => {
      const elapsed = Date.now() - start;
      if (method === 'POST') {
        requests.push({ method, id: (body as { operation_id: string }).operation_id, elapsed });
        submitted();
        return { state: 'queued' };
      }
      requests.push({ method: 'GET', id: path.split('/').at(-1)!, elapsed });
      if (elapsed === 29_000) return boundaryReply;
      if (elapsed >= 30_000) return terminalReply;
      return { state: 'queued' };
    });
    const run = askRecipeAssistant({ ...env.deps, recipeCatalog, visionGateway }, [], '晚餐', controller.signal);
    try {
      await started;
      await turn();
      await advance(30_000);
      const pending = await Promise.race([run, turn().then(() => undefined)]);
      assert.equal(pending?.kind, 'server_pending');
      assert.ok(pending?.kind === 'server_pending' && pending.resume);
      const id = requests[0]!.id;
      const row = () => env.deps.db.getFirstAsync<{ outcome: string; key_instance_id: string }>(
        'SELECT outcome, key_instance_id FROM recipe_ai_requests WHERE id=?', [id]);
      assert.equal((await row())?.outcome, 'delivery_uncertain');
      const recovery = pending.resume(controller.signal);
      await advance(250);
      assert.equal(requests.filter(request => request.elapsed >= 29_000).length, 1);
      finishBoundary({ state: 'dispatching' });
      await turn();
      await advance(500);
      assert.deepEqual(requests.filter(request => request.elapsed >= 29_000), [
        { method: 'GET', id, elapsed: 29_000 },
        { method: 'GET', id, elapsed: 30_750 },
      ]);
      if (terminal === 'account_switch') identity = 'account-b';
      finishTerminal(terminal === 'succeeded' || terminal === 'account_switch' ? success : { state: terminal });
      assert.equal((await recovery).kind, terminal === 'succeeded' ? 'ok'
        : terminal === 'account_switch' ? 'server_pending' : 'service_unavailable');
      assert.equal((await row())?.key_instance_id, 'account-a');
      assert.equal((await row())?.outcome, terminal === 'succeeded' ? 'succeeded'
        : terminal === 'account_switch' ? 'delivery_uncertain' : 'failed');
      await advance(1_000);
      assert.equal(requests.length, 14);
      assert.equal(requests.filter(request => request.method === 'POST').length, 1);
      assert.ok(requests.every(request => request.id === id));
      assert.equal(env.calls.length, 0);
    } finally {
      controller.abort();
      finishBoundary({ state: 'dispatching' });
      finishTerminal(success);
      await run;
      env.cleanup();
    }
  }
});

test('managed recipe backs off after a foreground GET network error and recovers the same operation', async t => {
  const advance = pollClock(t);
  for (const interruptedAt of [1, 3]) {
    for (const outcome of ['succeeded', 'failed', 'cancelled', 'abort', 'account_switch'] as const) {
      const env = await makeEnv();
      const controller = new AbortController();
      const start = Date.now();
      const lookups: { id: string; elapsed: number }[] = [];
      const submissions: string[] = [];
      let identity = 'account-a';
      let submitted!: () => void;
      let finish!: (value: unknown) => void;
      const started = new Promise<void>(resolve => { submitted = resolve; });
      const terminal = new Promise(resolve => { finish = resolve; });
      const success = { state: 'succeeded', result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' } };
      const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
        async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
      const visionGateway = createVisionGateway(() => identity, async (path, body, method) => {
        if (method === 'POST') {
          submissions.push((body as { operation_id: string }).operation_id);
          submitted();
          return { state: 'queued' };
        }
        lookups.push({ id: path.split('/').at(-1)!, elapsed: Date.now() - start });
        if (lookups.length < interruptedAt) return { state: 'queued' };
        if (lookups.length <= interruptedAt + 1) throw new AccountError(0, 'network');
        return terminal;
      });
      const run = askRecipeAssistant({ ...env.deps, recipeCatalog, visionGateway, pollingActivity: pollingActivity() },
        [], '晚餐', controller.signal);
      try {
        await started;
        await turn();
        const interruptedAtMs = interruptedAt === 1 ? 500 : 3_000;
        await advance(interruptedAtMs);
        const pending = await Promise.race([run, turn().then(() => undefined)]);
        assert.ok(pending?.kind === 'server_pending' && pending.resume);
        const id = submissions[0]!;
        const row = () => env.deps.db.getFirstAsync<{ outcome: string; key_instance_id: string }>(
          'SELECT outcome, key_instance_id FROM recipe_ai_requests WHERE id=?', [id]);
        assert.equal((await row())?.outcome, 'delivery_uncertain');
        const recovery = pending.resume(controller.signal);
        await turn();
        await advance(499);
        assert.equal(lookups.length, interruptedAt);
        if (outcome === 'abort') {
          controller.abort();
        } else {
          await advance(1);
          assert.deepEqual(lookups.at(-1), { id, elapsed: interruptedAtMs + 500 });
          await advance(999);
          assert.equal(lookups.length, interruptedAt + 1);
          await advance(1);
          assert.deepEqual(lookups.at(-1), { id, elapsed: interruptedAtMs + 1_500 });
          if (outcome === 'account_switch') identity = 'account-b';
          finish(outcome === 'succeeded' || outcome === 'account_switch' ? success : { state: outcome });
        }
        assert.equal((await recovery).kind, outcome === 'succeeded' ? 'ok'
          : outcome === 'failed' || outcome === 'cancelled' ? 'service_unavailable' : 'server_pending');
        assert.equal((await row())?.key_instance_id, 'account-a');
        assert.equal((await row())?.outcome, outcome === 'succeeded' ? 'succeeded'
          : outcome === 'failed' || outcome === 'cancelled' ? 'failed' : 'delivery_uncertain');
        await advance(3_000);
        assert.equal(lookups.length, interruptedAt + (outcome === 'abort' ? 0 : 2));
        assert.ok(lookups.every(lookup => lookup.id === id));
        assert.deepEqual(submissions, [id]);
        assert.equal(env.calls.length, 0);
      } finally {
        controller.abort();
        finish(success);
        await run;
        env.cleanup();
      }
    }
  }
});

const recipeTerminal = (state: 'succeeded' | 'failed' | 'cancelled') => state === 'succeeded'
  ? { state, result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' } }
  : { state };

async function managedRecipePollFixture(
  lookup: (id: string) => unknown,
  submit: (id: string) => unknown = () => ({ state: 'queued' }),
) {
  const env = await makeEnv();
  const posts: string[] = [];
  const reads: string[] = [];
  let identity = 'account-a';
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  const visionGateway = createVisionGateway(() => identity, async (path, body, method) => {
    if (method === 'POST') {
      const { operation_id: id } = body as { operation_id: string };
      posts.push(id);
      return submit(id);
    }
    const id = path.split('/').at(-1)!;
    reads.push(id);
    return lookup(id);
  });
  const deps = { ...env.deps, newId: randomUUID, recipeCatalog, visionGateway };
  return {
    posts, reads, cleanup: env.cleanup,
    switchAccount: () => { identity = 'account-b'; },
    ask: (question: string, signal: AbortSignal) => askRecipeAssistant(deps, [], question, signal),
    row: (id: string) => env.deps.db.getFirstAsync<{ outcome: string; key_instance_id: string }>(
      'SELECT outcome, key_instance_id FROM recipe_ai_requests WHERE id=?', [id]),
  };
}

for (const failureAt of ['initial', 'recovery'] as const) {
  for (const terminal of ['succeeded', 'failed', 'cancelled'] as const) {
    test(`batch9 P1 recipe resumes after ${failureAt} 503 and records ${terminal}`, async t => {
      const advance = pollClock(t);
      const controller = new AbortController();
      let attempt = 0;
      const scenario = await managedRecipePollFixture(() => {
        attempt++;
        if (attempt === 1) throw new AccountError(failureAt === 'initial' ? 503 : 0, 'temporary');
        if (attempt === 2) throw new AccountError(503, 'server');
        return recipeTerminal(terminal);
      });
      try {
        const run = scenario.ask('原问题', controller.signal);
        await turn();
        await advance(500);
        const pending = await Promise.race([run, turn().then(() => undefined)]);
        assert.ok(pending?.kind === 'server_pending' && pending.resume);
        const id = scenario.posts[0]!;
        const recovered = pending.resume(controller.signal);
        await turn();
        await advance(500);
        assert.deepEqual(scenario.reads, [id, id]);
        await advance(1_000);
        assert.equal((await recovered).kind, terminal === 'succeeded' ? 'ok' : 'service_unavailable');
        assert.deepEqual({ ...await scenario.row(id) }, { key_instance_id: 'account-a', outcome: terminal === 'succeeded' ? 'succeeded' : 'failed' });
        assert.deepEqual(scenario.reads, [id, id, id]);
        assert.deepEqual(scenario.posts, [id]);
      } finally { controller.abort(); scenario.cleanup(); }
    });
  }
}

test('batch9 P1 recipe recovery keeps a distinct ID when another submission is rejected', async t => {
  const advance = pollClock(t);
  for (const terminal of ['succeeded', 'failed', 'cancelled', 'account_switch'] as const) {
    const controller = new AbortController();
    const nextController = new AbortController();
    let submissions = 0;
    let reads = 0;
    let finish!: (value: unknown) => void;
    const result = new Promise(resolve => { finish = resolve; });
    const scenario = await managedRecipePollFixture(() => {
      if (++reads === 1) throw new AccountError(0, 'network');
      return result;
    }, () => {
      if (++submissions > 1) throw new AccountError(429, 'budget_exhausted');
      return { state: 'queued' };
    });
    try {
      const first = scenario.ask('原问题', controller.signal);
      await turn();
      await advance(500);
      const pending = await first;
      assert.ok(pending.kind === 'server_pending' && pending.resume);
      const original = scenario.posts[0]!;
      assert.equal(pending.operationId, original);
      const recovered = pending.resume(controller.signal);
      assert.equal((await scenario.ask('新问题', nextController.signal)).kind, 'quota');
      const next = scenario.posts[1]!;
      assert.notEqual(next, original);
      await advance(500);
      if (terminal === 'account_switch') scenario.switchAccount();
      finish(recipeTerminal(terminal === 'account_switch' ? 'succeeded' : terminal));
      assert.equal((await recovered).kind, terminal === 'succeeded' ? 'ok'
        : terminal === 'account_switch' ? 'server_pending' : 'service_unavailable');
      assert.equal((await scenario.row(original))?.outcome, terminal === 'succeeded' ? 'succeeded'
        : terminal === 'account_switch' ? 'delivery_uncertain' : 'failed');
      assert.equal((await scenario.row(original))?.key_instance_id, 'account-a');
      assert.equal((await scenario.row(next))?.outcome, 'not_sent');
      assert.deepEqual(scenario.posts, [original, next]);
      assert.deepEqual(scenario.reads, [original, original]);
    } finally {
      controller.abort();
      nextController.abort();
      scenario.cleanup();
    }
  }
});

for (const status of [401, 403, 410]) {
  test(`batch9 P1 recipe recovery stops on ${status} without another POST`, async t => {
    const advance = pollClock(t);
    const controller = new AbortController();
    let reads = 0;
    const scenario = await managedRecipePollFixture(() => {
      throw new AccountError(++reads === 1 ? 503 : status, 'lookup');
    });
    try {
      const first = scenario.ask('原问题', controller.signal);
      await turn();
      await advance(500);
      const pending = await first;
      assert.ok(pending.kind === 'server_pending' && pending.resume);
      const recovered = pending.resume(controller.signal);
      await turn();
      await advance(500);
      assert.deepEqual(await recovered, { kind: 'server_pending' });
      await advance(31_000);
      assert.deepEqual(scenario.posts, [pending.operationId]);
      assert.deepEqual(scenario.reads, [pending.operationId, pending.operationId]);
      assert.equal((await scenario.row(pending.operationId))?.outcome, 'delivery_uncertain');
    } finally { controller.abort(); scenario.cleanup(); }
  });
}

for (const boundary of ['cancelled', 'expired'] as const) {
  test(`batch9 P1 recipe recovery stops polling after it is ${boundary}`, async t => {
    const advance = pollClock(t);
    const controller = new AbortController();
    const times: number[] = [];
    const scenario = await managedRecipePollFixture(() => {
      times.push(Date.now());
      throw new AccountError(503, 'server');
    });
    try {
      const first = scenario.ask('原问题', controller.signal);
      await turn();
      await advance(500);
      const pending = await first;
      assert.ok(pending.kind === 'server_pending' && pending.resume);
      const expiresAt = Date.now() + 30_000;
      const recovered = pending.resume(controller.signal);
      await turn();
      await advance(500);
      if (boundary === 'cancelled') controller.abort();
      else await advance(30_000);
      assert.deepEqual(await recovered, { kind: 'server_pending' });
      const count = times.length;
      await advance(5_000);
      assert.equal(times.length, count);
      assert.deepEqual(scenario.posts, [pending.operationId]);
      assert.ok(scenario.reads.every(id => id === pending.operationId));
      assert.equal((await scenario.row(pending.operationId))?.outcome, 'delivery_uncertain');
      if (boundary === 'cancelled') assert.deepEqual(times, [500, 1_000]);
      else {
        assert.ok(count > 2);
        assert.ok(times.every(time => time < expiresAt));
      }
    } finally { controller.abort(); scenario.cleanup(); }
  });
}

test('managed failure presentation sends only sign-in problems to the account screen', () => {
  const row = (last_error_class: string) => ({ job_state: 'failed_final', photo_status: 'local_saved', last_error_class }) as Parameters<typeof retryAction>[0];
  assert.equal(retryAction(row('auth'), true, null, true), 'diagnostics');
  for (const kind of ['insufficient_balance', 'server', 'bad_request', 'rate_limited']) assert.equal(retryAction(row(kind), true, null, true), 'retry');
  assert.equal(retryAction(row('insufficient_balance'), true, null), 'diagnostics', 'BYOK behaviour unchanged');
  assert.equal(errorCopy('insufficient_balance', true), '识别额度不足，请稍后再试');
  assert.equal(errorCopy('auth', true), '登录已失效，请重新登录');
  assert.equal(errorCopy('auth'), '请检查识别服务配置');
});

test('photo save failure offers retry without asking for a DeepSeek Key', () => {
  const camera = readFileSync(new URL('../src/features/meals/MealCameraScreen.tsx', import.meta.url), 'utf8');
  const reviewCopy = camera.match(/title="照片保存失败"[\s\S]*?<\/Sheet>/)?.[0] ?? '';
  assert.match(reviewCopy, /label="重试"/);
  assert.doesNotMatch(reviewCopy, /Key|密钥|轻食记服务/);
});
