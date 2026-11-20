import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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

const hash = async (base64: string) => createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');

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
  const visionGateway = createVisionGateway(() => identity, hash, async (path, _body, method) => {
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
    assert.deepEqual(times, [0, 750, 1_750, 3_250, 5_250, 7_250, 8_000]);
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
        deadline: [750, 1_750, ...Array.from({ length: 29 }, (_, i) => 3_250 + i * 2_000)],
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
        identity: () => 'account', hashJpeg: async () => '', submit: async () => { throw new Error('unexpected'); },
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

test('managed recipe polling has its own backoff and preserves success, failure, cancellation and timeout', async t => {
  const advance = pollClock(t);
  for (const scenario of ['success', 'failed', 'cancelled', 'network', 'abort', 'abort_post', 'deadline'] as const) {
    const env = await makeEnv();
    const vision = scenario === 'success' ? await managedMeal([
      () => ({ state: 'queued' }), () => ({ state: 'queued' }),
      () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } }),
    ]) : null;
    try {
      const start = Date.now();
      const times: number[] = [];
      let submitted!: () => void;
      const started = new Promise<void>(resolve => { submitted = resolve; });
      let losePostReply!: () => void;
      const postInFlight = new Promise<void>(resolve => { losePostReply = resolve; });
      const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
        async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
      const visionGateway = createVisionGateway(() => 'account', hash, async (_path, _body, method) => {
        if (method === 'POST') {
          submitted();
          if (scenario === 'abort_post') {
            await postInFlight;
            throw new AccountError(0, 'network');
          }
          return { state: 'queued' };
        }
        times.push(Date.now() - start);
        if (scenario === 'network') throw new AccountError(0, 'network');
        if (scenario === 'cancelled' || scenario === 'failed') return { state: scenario };
        if (scenario === 'success' && times.length === 6) return { state: 'dispatching' };
        if (scenario === 'success' && times.length === 7) {
          return { state: 'succeeded', result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' } };
        }
        return { state: 'queued' };
      });
      const controller = new AbortController();
      const run = askRecipeAssistant({ ...env.deps, recipeCatalog, visionGateway }, [], '晚餐', controller.signal);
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
      await advance(29_999);
      if (scenario === 'deadline') assert.equal(stopped, false);
      await advance(1);
      const result = await run;
      assert.equal(result.kind, scenario === 'success' ? 'ok'
        : scenario === 'failed' || scenario === 'cancelled' ? 'service_unavailable' : 'server_pending');
      assert.deepEqual(times, {
        success: [500, 1_250, 2_250, 3_750, 5_750, 7_750, 8_250],
        failed: [500], cancelled: [500], network: [500], abort: [], abort_post: [],
        deadline: [500, 1_250, 2_250, 3_750, ...Array.from({ length: 13 }, (_, i) => 5_750 + i * 2_000), 30_000],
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

test('managed failure presentation sends only sign-in problems to the account screen', () => {
  const row = (last_error_class: string) => ({ job_state: 'failed_final', photo_status: 'local_saved', last_error_class }) as Parameters<typeof retryAction>[0];
  assert.equal(retryAction(row('auth'), true, null, true), 'diagnostics');
  for (const kind of ['insufficient_balance', 'server', 'bad_request', 'rate_limited']) assert.equal(retryAction(row(kind), true, null, true), 'retry');
  assert.equal(retryAction(row('insufficient_balance'), true, null), 'diagnostics', 'BYOK behaviour unchanged');
  assert.equal(errorCopy('insufficient_balance', true), '识别额度不足，请稍后再试');
  assert.equal(errorCopy('auth', true), '登录已失效，请重新登录');
  assert.equal(errorCopy('auth'), '请检查识别服务配置');
});

test('managed-only copy never asks for a DeepSeek Key', () => {
  const camera = readFileSync(new URL('../src/features/meals/MealCameraScreen.tsx', import.meta.url), 'utf8');
  const managedCopy = camera.match(/managed \? '([^']+)'/)?.[1] ?? '';
  assert.ok(managedCopy.includes('轻食记服务'));
  assert.doesNotMatch(managedCopy, /Key|密钥/);
});
