import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { AccountError, createAccountHttp, type AccountTransport } from '../src/application/accounts/api.ts';
import { AccountSession } from '../src/application/accounts/session.ts';
import { SyntheticAccountBackend } from '../src/application/accounts/mock.ts';
import { classifyGatewayRejection, createVisionGateway } from '../src/application/accounts/visionGateway.ts';
import { waitForPoll } from '../src/application/gatewayPolling.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { markRecognitionProgressFrame, reportRecognitionTiming, startRecognitionTiming } from '../src/application/recognitionTiming.ts';
import { getLogEntries } from '../src/infrastructure/logging/logger.ts';
import { askRecipeAssistant } from '../src/application/recipeAssistant.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { retrySubmittedMealJob } from '../src/infrastructure/persistence/mealRepository.ts';
import { assertMealCanChangePhotos } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { pendingReplace } from '../src/infrastructure/persistence/replacePhotoRepository.ts';
import { APPEND_PREFIX } from '../src/domain/meals/appendOperation.ts';
import { REPLACE_PREFIX } from '../src/domain/meals/replaceOperation.ts';
import { describeAskFailure } from '../src/features/recipes/assistantCopy.ts';
import { errorCopy, retryAction } from '../src/features/meals/presentation.ts';
import { createRemoteRecipeCatalog } from '../src/infrastructure/recipes/remoteCatalog.ts';
import { makeEnv, memorySecretStorage, openNodeDb, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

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
  const operations: string[] = [];
  let firstRequest!: () => void;
  const started = new Promise<void>(resolve => { firstRequest = resolve; });
  let step = 0;
  const visionGateway = createVisionGateway(() => identity, async (path, body, method, _signal, onHttpStart) => {
    if (method === 'POST') onHttpStart?.();
    firstRequest();
    log.push(`${method} ${path.startsWith('/v1/ai/operations/') ? 'lookup' : path}`);
    operations.push(method === 'POST' ? (body as { operation_id: string }).operation_id : path.split('/').at(-1)!);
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
  return { env, deps, job, log, operations, row, started, switchAccount: () => { identity = randomUUID(); } };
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
    startRecognitionTiming(m.deps.db, m.job.id, performance.now());
    markRecognitionProgressFrame(m.deps.db, m.job.id);
    const entriesBefore = getLogEntries().length;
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
    const timing = getLogEntries().slice(entriesBefore).filter(entry => entry.event === 'recognition.timing')
      .map(entry => JSON.parse(entry.detail!));
    assert.deepEqual(timing.map(({ phase, outcome, reason, missingReason }) => ({ phase, outcome, reason, missingReason })), [
      { phase: 'outcome', outcome: 'timeout', reason: 'poll_deadline', missingReason: null },
    ]);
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
    assert.deepEqual(times, [0, 500, 1_250, 2_250, 3_250, 4_250, 4_750]);
    assert.equal(m.env.calls.length, 0);
  } finally { m.env.cleanup(); }
});

test('managed recognition keeps the slow phase after a status change', async t => {
  const advance = pollClock(t);
  const times: number[] = [];
  const record = (response: () => unknown) => () => { times.push(Date.now()); return response(); };
  const m = await managedMeal([record(() => ({ state: 'queued' })), record(() => Date.now() >= 20_000
    ? { state: 'succeeded', result: { content: VALID_RECOGNITION } }
    : { state: Date.now() >= 17_000 ? 'dispatching' : 'queued' })]);
  try {
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
    await m.started;
    await turn();
    await advance(25_000);
    assert.equal((await run).completed, 1);
    assert.deepEqual(times.slice(-4), [15_250, 17_250, 19_250, 21_250]);
  } finally { m.env.cleanup(); }
});

test('slow-phase replies that arrive late never overlap and keep the original operation', async t => {
  const advance = pollClock(t);
  for (const ending of ['succeeded', 'delivery_uncertain'] as const) {
    const starts: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const t0 = Date.now();
    const m = await managedMeal([() => ({ state: 'queued' }), () => {
      const startedAt = Date.now() - t0;
      starts.push(startedAt);
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      const reply = startedAt < 22_000 ? { state: 'queued' }
        : ending === 'succeeded' ? { state: 'succeeded', result: { content: VALID_RECOGNITION } } : { state: 'delivery_uncertain' };
      return new Promise(resolve => setTimeout(() => { inFlight -= 1; resolve(reply); }, startedAt >= 15_000 ? 2_500 : 0));
    }]);
    try {
      const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
      await m.started;
      await turn();
      await advance(30_000);
      const summary = await run;
      assert.equal(ending === 'succeeded' ? summary.completed : summary.failed, 1);
      // Each slow read waits a full 2s after the previous reply (15.25+2.5+2, 19.75+2.5+2).
      assert.deepEqual(starts.slice(-3), [15_250, 19_750, 24_250]);
      assert.equal(maxInFlight, 1);
      assert.equal((await m.row())?.state, ending === 'succeeded' ? 'completed' : 'queued');
      assert.equal(m.log.filter(entry => entry.startsWith('POST')).length, 1);
      assert.deepEqual(new Set(m.operations), new Set([m.job.id]));
      assert.equal(m.env.calls.length, 0);
    } finally { m.env.cleanup(); }
  }
});

test('cancelling during a slow-phase wait stops reads at once without a new submission', async t => {
  const advance = pollClock(t);
  const times: number[] = [];
  const m = await managedMeal([() => ({ state: 'queued' }), () => { times.push(Date.now()); return { state: 'queued' }; }]);
  try {
    const controller = new AbortController();
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id, signal: controller.signal });
    await m.started;
    await turn();
    await advance(18_000);
    controller.abort();
    const result = await Promise.race([run, turn().then(() => undefined)]);
    assert.equal(result?.stopReason, 'cancelled');
    await advance(10_000);
    assert.deepEqual(times.slice(-2), [15_250, 17_250]);
    assert.equal(m.log.filter(entry => entry.startsWith('POST')).length, 1);
    assert.equal((await m.row())?.state, 'processing');
  } finally { m.env.cleanup(); }
});

test('recognition timing records the slow-phase read that first observed success', async t => {
  const advance = pollClock(t);
  t.mock.method(performance, 'now', () => Date.now());
  const m = await managedMeal([() => ({ state: 'queued' }), () => Date.now() >= 18_000
    ? { state: 'succeeded', result: { content: VALID_RECOGNITION, usage: { provider_latency_ms: 17_000 } } }
    : { state: 'queued' }]);
  try {
    startRecognitionTiming(m.deps.db, m.job.id, performance.now());
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
    await m.started;
    await turn();
    await advance(25_000);
    assert.equal((await run).completed, 1);
    const before = getLogEntries().filter(entry => entry.event === 'recognition.timing' && JSON.parse(entry.detail!).phase === 'legacy_summary').length;
    reportRecognitionTiming(m.deps.db, m.job.id);
    const logs = getLogEntries().filter(entry => entry.event === 'recognition.timing' && JSON.parse(entry.detail!).phase === 'legacy_summary');
    assert.equal(logs.length, before + 1);
    const timing = JSON.parse(logs.at(-1)!.detail!) as Record<string, number | null>;
    // Success lands at 18s; the 2s slow cadence reads it at 19.25s (the 2–3s cadence read it at 20.25s).
    assert.equal(timing.successObservedMs, 19_250);
    assert.equal(timing.postSentMs, 0);
    assert.equal(timing.postAcknowledgedMs, 0);
    assert.ok(timing.persistedMs! >= 19_250);
    assert.equal(timing.providerMs, 17_000);
    assert.equal(m.log.filter(entry => entry.startsWith('POST')).length, 1);
  } finally { m.env.cleanup(); }
});

test('managed recognition does not restart the fast window when returning to the foreground', async t => {
  const advance = pollClock(t);
  const activity = pollingActivity();
  const times: number[] = [];
  const record = (response: () => unknown) => () => { times.push(Date.now()); return response(); };
  const m = await managedMeal([record(() => ({ state: 'queued' })), record(() => Date.now() >= 26_000
    ? { state: 'succeeded', result: { content: VALID_RECOGNITION } } : { state: 'queued' })]);
  try {
    m.deps.pollingActivity = activity;
    const run = runPendingJobs(m.deps, { targetJobId: m.job.id });
    await m.started;
    await turn();
    await advance(10_000);
    activity.setActive(false);
    await advance(12_000);
    activity.setActive(true);
    await turn();
    await advance(8_000);
    assert.equal((await run).completed, 1);
    // No reads while in the background (9.25s → 22s), then the 2s slow cadence resumes.
    assert.deepEqual(times.slice(-4), [9_250, 22_000, 24_000, 26_000]);
    assert.equal(activity.listenerCount(), 0);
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
        deadline: [500, 1_250, 2_250, ...Array.from({ length: 13 }, (_, i) => 3_250 + i * 1_000),
          ...Array.from({ length: 22 }, (_, i) => 17_250 + i * 2_000)],
        abort: [], cancelled: [500], network: [500],
        fresh_404: [500, 1_250, 2_000, 2_750, 3_500, 4_250],
      }[scenario]);
      assert.equal(m.env.calls.length, 0);
    } finally { m.env.cleanup(); }
  }
});

test('managed recognition needs no personal DeepSeek Key: status, startup and a mock HTTPS-style submission', async () => {
  const m = await managedMeal([() => ({ state: 'queued' }), () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } })]);
  try {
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
    assert.deepEqual(m.operations, [m.job.id, m.job.id, m.job.id]);
    assert.equal((await m.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM ai_jobs'))?.n, 1);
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

test('delivery_uncertain manual retry and restart only query the original operation, then accept late success', async () => {
  const m = await managedMeal([
    () => ({ state: 'queued' }),
    () => ({ state: 'delivery_uncertain' }),
    () => ({ state: 'delivery_uncertain' }),
    () => ({ state: 'succeeded', result: { content: VALID_RECOGNITION } }),
  ]);
  try {
    assert.equal((await runPendingJobs(m.deps, { targetJobId: m.job.id, trigger: 'manual' })).failed, 1);
    assert.equal((await m.row())?.state, 'queued');
    const consentsBefore = await m.deps.db.getAllAsync('SELECT * FROM job_cost_consents');
    const attemptsBefore = await m.deps.db.getAllAsync('SELECT * FROM job_request_attempts');
    assert.equal(consentsBefore.length, 1);
    assert.equal(attemptsBefore.length, 1);

    assert.equal((await runPendingJobs(m.deps, { targetJobId: m.job.id, trigger: 'manual' })).failed, 1);
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'GET lookup', 'GET lookup']);
    assert.deepEqual(m.operations, [m.job.id, m.job.id, m.job.id]);
    assert.deepEqual(await m.deps.db.getAllAsync('SELECT * FROM job_cost_consents'), consentsBefore);
    assert.deepEqual(await m.deps.db.getAllAsync('SELECT * FROM job_request_attempts'), attemptsBefore);

    m.env.nodeDb.close();
    m.env.nodeDb = await openNodeDb(m.env.dbPath);
    m.deps.db = m.env.nodeDb.db;
    assert.equal((await runPendingJobs(m.deps, { trigger: 'app_start' })).completed, 1);
    assert.equal((await m.row())?.state, 'completed');
    assert.deepEqual(m.log, ['POST /v1/ai/recognitions', 'GET lookup', 'GET lookup', 'GET lookup']);
    assert.deepEqual(m.operations, [m.job.id, m.job.id, m.job.id, m.job.id]);
    assert.equal((await m.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM ai_jobs'))?.n, 1);
    assert.deepEqual(await m.deps.db.getAllAsync('SELECT * FROM job_cost_consents'), consentsBefore);
    assert.deepEqual(await m.deps.db.getAllAsync('SELECT * FROM job_request_attempts'), attemptsBefore);
    assert.equal(m.env.calls.length, 0);
  } finally { m.env.cleanup(); }
});

test('background recovery reaches the eleventh pending operation once, then runs a manual job', async () => {
  const env = await makeEnv();
  const jobs: string[] = [];
  const requests: { method: string; operationId: string }[] = [];
  let manualJobId = '';
  env.deps.visionGateway = createVisionGateway(() => 'recovery-account', async (path, body, method) => {
    const operationId = method === 'POST' ? (body as { operation_id: string }).operation_id : path.split('/').at(-1)!;
    requests.push({ method: method ?? 'GET', operationId });
    if (method === 'POST') return { state: 'queued' };
    return operationId === jobs[10] || operationId === manualJobId
      ? { state: 'succeeded', result: { content: VALID_RECOGNITION } }
      : { state: 'delivery_uncertain' };
  });
  try {
    for (let index = 0; index < 11; index += 1) {
      const meal = await submitPhoto(env.deps, { clientOpId: `recovery-${index}`,
        sourceUri: await writeFakePhoto(env.srcDir, `recovery-${index}.jpg`), captureSource: 'library', width: 10, height: 10 });
      const jobId = meal.jobId!;
      jobs.push(jobId);
      await env.deps.db.runAsync("UPDATE ai_jobs SET state='queued',attempts=1,locked_at=NULL,next_attempt_at=NULL WHERE id=?", [jobId]);
      await env.deps.db.runAsync(`INSERT INTO job_cost_consents (job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
        VALUES (?,'delivery_uncertain',?,'manual','cost-notice-v1','queue-v1',1,0,'recovery-account')`, [jobId, env.clock.t]);
      await env.deps.db.runAsync("INSERT INTO job_request_attempts (job_id,started_at,outcome,finished_at) VALUES (?,?,'delivery_uncertain',?)", [jobId, env.clock.t, env.clock.t]);
      await env.deps.db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [`ai_gateway_operation:${jobId}`, String(env.clock.t)]);
    }
    const consentsBefore = await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents ORDER BY job_id');
    const attemptsBefore = await env.deps.db.getAllAsync('SELECT * FROM job_request_attempts ORDER BY job_id');
    const summary = await runPendingJobs(env.deps, { trigger: 'background_recovery' });
    assert.equal(summary.processed, 11);
    assert.equal(summary.completed, 1);
    assert.equal(summary.failed, 10);
    for (const jobId of jobs) {
      assert.equal(requests.filter(request => request.operationId === jobId && request.method === 'GET').length, 1, jobId);
      assert.equal(requests.filter(request => request.operationId === jobId && request.method === 'POST').length, 0, jobId);
    }
    assert.equal((await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [jobs[10]!]))?.state, 'completed');
    assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents ORDER BY job_id'), consentsBefore);
    assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM job_request_attempts ORDER BY job_id'), attemptsBefore);

    const manual = await submitPhoto(env.deps, { clientOpId: 'manual-after-recovery',
      sourceUri: await writeFakePhoto(env.srcDir, 'manual-after-recovery.jpg'), captureSource: 'library', width: 10, height: 10 });
    manualJobId = manual.jobId!;
    assert.equal((await runPendingJobs(env.deps, { targetJobId: manualJobId, trigger: 'manual' })).completed, 1);
    assert.equal(requests.filter(request => request.operationId === manualJobId && request.method === 'POST').length, 1);
    assert.equal(requests.filter(request => request.operationId === manualJobId && request.method === 'GET').length, 1);
    assert.equal(requests.filter(request => request.method === 'POST').length, 1);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});

test('submitted retries preserve append, correction and retake type, source photo and description', async () => {
  const env = await makeEnv();
  try {
    const save = async (name: string) => submitPhoto(env.deps, { clientOpId: name,
      sourceUri: await writeFakePhoto(env.srcDir, `${name}.jpg`), captureSource: 'camera', width: 10, height: 10 });
    const terminal = async (jobId: string) => {
      await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE id=?", [jobId]);
      await env.deps.db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', [`ai_gateway_operation:${jobId}`, '1']);
    };

    const appendBase = await save('append-base');
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE id=?", [appendBase.jobId!]);
    const append = await appendMealPhoto(env.deps, { clientOpId: 'append-source', mealId: appendBase.mealId,
      sourceUri: await writeFakePhoto(env.srcDir, 'append-source.jpg'), captureSource: 'camera', width: 10, height: 10 });
    await terminal(append.jobId);
    await retrySubmittedMealJob(env.deps.db, { sourceJobId: append.jobId, jobId: 'append-retry', now: env.clock.t });

    const correctionBase = await save('correction-base');
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE id=?", [correctionBase.jobId!]);
    const secondPhoto = await appendMealPhoto(env.deps, { clientOpId: 'correction-second', mealId: correctionBase.mealId,
      sourceUri: await writeFakePhoto(env.srcDir, 'correction-second.jpg'), captureSource: 'camera', width: 10, height: 10 });
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='completed' WHERE id=?", [secondPhoto.jobId!]);
    const correctionPhoto = (await env.deps.db.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [correctionBase.jobId!]))!.photo_id;
    const correctionJson = JSON.stringify({ task_description: '少油，只要这张照片',
      replace_review: { status: 'pending', mode: 'correction', baseRevision: 1, targetPhotoId: correctionPhoto } });
    await env.deps.db.runAsync(`INSERT INTO ai_jobs (id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,result_json,created_at,updated_at)
      VALUES ('correction-source',?,'recognize_photo',?,?,'failed_final',1,'fixture',?,?,?)`,
    [`${REPLACE_PREFIX}correction:correction-source`, correctionBase.mealId, correctionPhoto, correctionJson, env.clock.t, env.clock.t]);
    await env.deps.db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?)', ['ai_gateway_operation:correction-source', '1']);
    await retrySubmittedMealJob(env.deps.db, { sourceJobId: 'correction-source', jobId: 'correction-retry', now: env.clock.t });

    const old = await save('retake-old');
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE id=?", [old.jobId!]);
    const retake = await submitPhoto(env.deps, { clientOpId: 'retake-new', retake: { oldMealId: old.mealId, mealType: null },
      sourceUri: await writeFakePhoto(env.srcDir, 'retake-new.jpg'), captureSource: 'camera', width: 10, height: 10 });
    await terminal(retake.jobId!);
    await retrySubmittedMealJob(env.deps.db, { sourceJobId: retake.jobId!, jobId: 'retake-retry', now: env.clock.t });

    const appendRetry = await env.deps.db.getFirstAsync<{ idempotency_key: string; photo_id: string }>('SELECT idempotency_key,photo_id FROM ai_jobs WHERE id=?', ['append-retry']);
    const appendSource = await env.deps.db.getFirstAsync<{ idempotency_key: string; photo_id: string }>('SELECT idempotency_key,photo_id FROM ai_jobs WHERE id=?', [append.jobId]);
    assert.equal(appendRetry?.idempotency_key, `${appendSource!.idempotency_key}:retry:append-retry`);
    assert.ok(appendRetry!.idempotency_key.startsWith(APPEND_PREFIX));
    assert.equal(appendRetry?.photo_id, appendSource?.photo_id);
    const correctionRetry = await env.deps.db.getFirstAsync<{ idempotency_key: string; photo_id: string; result_json: string }>(
      'SELECT idempotency_key,photo_id,result_json FROM ai_jobs WHERE id=?', ['correction-retry']);
    assert.equal(correctionRetry?.idempotency_key, `${REPLACE_PREFIX}correction:correction-retry`);
    assert.equal(correctionRetry?.photo_id, correctionPhoto);
    assert.deepEqual(JSON.parse(correctionRetry!.result_json), JSON.parse(correctionJson));
    assert.equal((await env.deps.db.getFirstAsync<{ job_id: string }>("SELECT job_id FROM retake_operations WHERE operation_id='retake-new'"))?.job_id, retake.jobId);
    assert.equal((await env.deps.db.getFirstAsync<{ photo_id: string }>("SELECT photo_id FROM ai_jobs WHERE id='retake-retry'"))?.photo_id,
      (await env.deps.db.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [retake.jobId!]))?.photo_id);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_cost_consents'))?.n, 0);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_request_attempts'))?.n, 0);

    assert.equal((await pendingReplace(env.deps.db, correctionBase.mealId))?.jobId, 'correction-retry');
    await assert.rejects(retrySubmittedMealJob(env.deps.db, { sourceJobId: 'correction-source', jobId: 'duplicate-correction', now: env.clock.t }));
    const requests: string[] = [];
    env.deps.visionGateway = createVisionGateway(() => 'synthetic-correction-account', async (_path, _body, method) => {
      requests.push(method ?? 'GET');
      return method === 'POST' ? { state: 'queued' } : { state: 'succeeded', result: { content: VALID_RECOGNITION } };
    });
    assert.equal((await runPendingJobs(env.deps, { targetJobId: 'correction-retry', trigger: 'manual' })).completed, 1);
    assert.deepEqual(requests, ['POST', 'GET']);
    assert.equal(await pendingReplace(env.deps.db, correctionBase.mealId), null);
    await assertMealCanChangePhotos(env.deps.db, correctionBase.mealId);
    const source = await env.deps.db.getFirstAsync<{ state: string; result_json: string }>(
      "SELECT state,result_json FROM ai_jobs WHERE id='correction-source'");
    assert.equal(source?.state, 'failed_final');
    assert.equal(JSON.parse(source!.result_json).task_description, '少油，只要这张照片');
  } finally { env.cleanup(); }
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
      assert.doesNotMatch(notice.text, /Key|密钥/);
      assert.equal(lookups.length, lookup ? 1 : 0);
      assert.equal(env.calls.length, 0);
    } finally { env.cleanup(); }
  }
});

type AccountRecipeRequest = { method: string; operationId: string; signal: AbortSignal };

async function accountRecipeFixture(respond: (request: AccountRecipeRequest) => Response | Promise<Response>) {
  const env = await makeEnv();
  const storage = memorySecretStorage();
  const backend = new SyntheticAccountBackend(storage, randomUUID, async value => createHash('sha256').update(value).digest('hex'));
  const requests: AccountRecipeRequest[] = [];
  const http = createAccountHttp('https://hk.example.com', (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const operationId = method === 'POST'
      ? (JSON.parse(String(init?.body)) as { operation_id: string }).operation_id
      : String(input).split('/').at(-1)!;
    const request = { method, operationId, signal: init?.signal as AbortSignal };
    requests.push(request);
    return respond(request);
  }) as typeof fetch);
  let refreshWork: (() => Promise<void>) | undefined;
  const transport: AccountTransport = { request: async (path, body, access, method, signal) => {
    if (path.startsWith('/v1/ai/')) return http.request(path, body, access, method, signal);
    if (path === '/v1/auth/refresh') await refreshWork?.();
    return backend.request(path, body, access, method);
  } };
  let now = Date.UTC(2026, 0, 1);
  const session = new AccountSession(transport, storage, () => now);
  const owner = await session.register('managed-recipe@example.com', 'Synthetic-Password-1234');
  const identity = () => session.state.user?.id === owner.id && session.state.phase === 'ready' ? owner.id : null;
  const visionGateway = createVisionGateway(identity, (path, body, method, signal) =>
    session.authorized(path, body, method, undefined, owner.id, signal));
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  return {
    requests,
    deps: { ...env.deps, newId: randomUUID, recipeCatalog, visionGateway },
    expireAccess: () => { now += 10_000_000; },
    holdRefresh: (work: () => Promise<void>) => { refreshWork = work; },
    row: () => env.deps.db.getFirstAsync<{ id: string; outcome: string; key_instance_id: string }>(
      'SELECT id, outcome, key_instance_id FROM recipe_ai_requests'),
    cleanup: env.cleanup,
  };
}

const managedRecipeSuccess = () => Response.json({
  state: 'succeeded', result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' },
});

test('S-02 托管首次凭证刷新期间取消：原账号恢复后 AI POST 仍为零', async () => {
  const fixture = await accountRecipeFixture(() => { throw new Error('不应进入 AI fetch'); });
  try {
    const refreshStarted = Promise.withResolvers<void>();
    const releaseRefresh = Promise.withResolvers<void>();
    fixture.holdRefresh(async () => { refreshStarted.resolve(); await releaseRefresh.promise; });
    fixture.expireAccess();
    const controller = new AbortController();
    const pending = askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
    await refreshStarted.promise;
    controller.abort();
    releaseRefresh.resolve();
    assert.equal((await pending).kind, 'server_pending');
    assert.deepEqual(fixture.requests, []);
    const row = await fixture.row();
    assert.equal(row?.outcome, 'not_sent');
  } finally { fixture.cleanup(); }
});

test('S-02 托管 401 后刷新期间取消：不重试 POST，保留明确拒绝的 not_sent', async () => {
  const fixture = await accountRecipeFixture(() => Response.json({ error: { code: 'request_failed' } }, { status: 401 }));
  try {
    const refreshStarted = Promise.withResolvers<void>();
    const releaseRefresh = Promise.withResolvers<void>();
    fixture.holdRefresh(async () => { refreshStarted.resolve(); await releaseRefresh.promise; });
    const controller = new AbortController();
    const pending = askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
    await refreshStarted.promise;
    controller.abort();
    releaseRefresh.resolve();
    assert.equal((await pending).kind, 'sign_in');
    assert.deepEqual(fixture.requests.map(request => request.method), ['POST']);
    const row = await fixture.row();
    assert.equal(row?.id, fixture.requests[0]?.operationId);
    assert.equal(row?.outcome, 'not_sent');
  } finally { fixture.cleanup(); }
});

test('S-02 托管 fetch 已开始：中断与未知 5xx 保持不确定，迟到明确成功按成功结算', async () => {
  for (const scenario of ['uncertain', 'late_ambiguous', 'late_success'] as const) {
    const started = Promise.withResolvers<void>();
    const lateResponse = Promise.withResolvers<Response>();
    const fixture = await accountRecipeFixture(request => {
      started.resolve();
      if (scenario !== 'uncertain') return lateResponse.promise;
      return new Promise<Response>((_, reject) => {
        request.signal.addEventListener('abort', () => reject(new TypeError('synthetic abort')), { once: true });
      });
    });
    try {
      const controller = new AbortController();
      const pending = askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
      await started.promise;
      controller.abort();
      if (scenario === 'late_success') lateResponse.resolve(managedRecipeSuccess());
      if (scenario === 'late_ambiguous') lateResponse.resolve(Response.json({ error: { code: 'unknown_proxy_failure' } }, { status: 500 }));
      assert.equal((await pending).kind, scenario === 'late_success' ? 'service_unavailable' : 'server_pending');
      assert.deepEqual(fixture.requests.map(request => request.method), ['POST']);
      assert.equal(fixture.requests[0]?.signal.aborted, true);
      const row = await fixture.row();
      assert.equal(row?.id, fixture.requests[0]?.operationId);
      assert.equal(row?.outcome, scenario === 'late_success' ? 'succeeded' : 'delivery_uncertain');
    } finally { fixture.cleanup(); }
  }
});

test('S-02 托管正常发送仍只 POST 一次并记 succeeded', async () => {
  const fixture = await accountRecipeFixture(managedRecipeSuccess);
  try {
    assert.equal((await askRecipeAssistant(fixture.deps, [], '晚餐')).kind, 'ok');
    assert.deepEqual(fixture.requests.map(request => request.method), ['POST']);
    const row = await fixture.row();
    assert.equal(row?.id, fixture.requests[0]?.operationId);
    assert.equal(row?.outcome, 'succeeded');
  } finally { fixture.cleanup(); }
});

test('S-02 托管授权写入等待期间取消：AI POST 为零且授权行记 not_sent', async () => {
  const env = await makeEnv();
  try {
    const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
      async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
    const posts: string[] = [];
    const reads: string[] = [];
    const visionGateway = createVisionGateway(() => 'account-a', async (path, body, method) => {
      if (method === 'POST') {
        posts.push((body as { operation_id: string }).operation_id);
        return { state: 'succeeded', result: { content: '{"reply":"不应发布","recommendations":[]}' } };
      }
      reads.push(path.split('/').at(-1)!);
      return { state: 'queued' };
    });
    const writeStarted = Promise.withResolvers<void>();
    const releaseWrite = Promise.withResolvers<void>();
    const runAsync = env.deps.db.runAsync.bind(env.deps.db);
    let hold = true;
    env.deps.db.runAsync = (async (sql: string, params?: never[]) => {
      if (hold && /INSERT INTO recipe_ai_requests/.test(sql)) {
        hold = false;
        writeStarted.resolve();
        await releaseWrite.promise;
      }
      return runAsync(sql, params);
    }) as typeof env.deps.db.runAsync;
    const controller = new AbortController();
    const pending = askRecipeAssistant({ ...env.deps, recipeCatalog, visionGateway }, [], '晚餐', controller.signal);
    await writeStarted.promise;
    controller.abort();
    releaseWrite.resolve();
    assert.equal((await pending).kind, 'server_pending');
    assert.deepEqual(posts, []);
    assert.deepEqual(reads, []);
    const rows = await env.deps.db.getAllAsync<{ outcome: string; error_class: string | null }>(
      'SELECT outcome, error_class FROM recipe_ai_requests');
    assert.deepEqual(rows.map(row => ({ ...row })), [{ outcome: 'not_sent', error_class: 'unknown' }]);
  } finally { env.cleanup(); }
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

test('S-02 托管恢复只查询原 operationId，关闭中止在途 GET 且不再轮询', async t => {
  const advance = pollClock(t);
  const secondRead = Promise.withResolvers<void>();
  const signals: (AbortSignal | undefined)[] = [];
  let attempts = 0;
  const scenario = await managedRecipePollFixture((_id, signal) => {
    attempts++;
    signals.push(signal);
    if (attempts === 1) throw new AccountError(0, 'network');
    secondRead.resolve();
    return new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(new AccountError(0, 'network')), { once: true });
    });
  });
  const controller = new AbortController();
  try {
    const run = scenario.ask('原问题', controller.signal);
    await turn();
    await advance(500);
    const pending = await Promise.race([run, turn().then(() => undefined)]);
    assert.ok(pending?.kind === 'server_pending' && pending.resume);
    const id = scenario.posts[0]!;
    const recovery = pending.resume(controller.signal);
    await turn();
    await advance(500);
    await secondRead.promise;
    controller.abort();
    assert.equal(signals[1]?.aborted, true);
    assert.equal((await recovery).kind, 'server_pending');
    await advance(5_000);
    assert.deepEqual(scenario.posts, [id]);
    assert.deepEqual(scenario.reads, [id, id]);
    assert.equal((await scenario.row(id))?.outcome, 'delivery_uncertain');
  } finally { controller.abort(); scenario.cleanup(); }
});

async function managedRecipePollFixture(
  lookup: (id: string, signal?: AbortSignal) => unknown,
  submit: (id: string) => unknown = () => ({ state: 'queued' }),
) {
  const env = await makeEnv();
  const posts: string[] = [];
  const reads: string[] = [];
  let identity = 'account-a';
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://hk.example.com', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  const visionGateway = createVisionGateway(() => identity, async (path, body, method, signal) => {
    if (method === 'POST') {
      const { operation_id: id } = body as { operation_id: string };
      posts.push(id);
      return submit(id);
    }
    const id = path.split('/').at(-1)!;
    reads.push(id);
    return lookup(id, signal);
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
      const recoveredResult = await recovered;
      if (boundary === 'cancelled') assert.deepEqual(recoveredResult, { kind: 'server_pending' });
      else {
        assert.ok(recoveredResult.kind === 'server_pending' && recoveredResult.resume);
        assert.equal(recoveredResult.operationId, pending.operationId);
      }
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

test('client upgrade preserves the legacy photo and queued consent without auto-submitting it to the account gateway', async () => {
  const env = await makeEnv();
  try {
    const uri = await writeFakePhoto(env.srcDir, 'upgrade-old-photo.jpg');
    const meal = await submitPhoto(env.deps, {
      clientOpId: 'upgrade-old-meal', sourceUri: uri, captureSource: 'camera', width: 10, height: 10,
    });
    const jobId = meal.jobId!;
    const photo = (await env.deps.db.getFirstAsync<{ relative_path: string; sha256: string }>(
      'SELECT relative_path,sha256 FROM meal_photos WHERE meal_id=?', [meal.mealId]))!;
    await env.deps.db.runAsync(
      `INSERT INTO job_cost_consents
        (job_id,state,authorized_at,source,notice_version,rule_version,allowed_requests,remaining_requests,key_instance_id)
        VALUES (?,'granted',?,'new_photo','cost-notice-v1','queue-v1',3,3,'retired-local-credential')`,
      [jobId, env.clock.t],
    );
    env.nodeDb.close();
    const reopened = await openNodeDb(env.dbPath);
    try {
      env.deps.db = reopened.db;
      env.enableAi();
      for (const trigger of ['app_start', 'app_resume', 'network_restored', 'due_check']) {
        assert.equal((await runPendingJobs(env.deps, { trigger, localOnly: true })).processed, 0);
      }
      assert.equal(env.calls.length, 0);
      assert.equal(await env.deps.files.sha256(photo.relative_path), photo.sha256);
      assert.ok(await reopened.db.getFirstAsync('SELECT id FROM meals WHERE id=? AND deleted_at IS NULL', [meal.mealId]));
      assert.equal((await reopened.db.getFirstAsync<{ remaining_requests: number }>(
        'SELECT remaining_requests FROM job_cost_consents WHERE job_id=?', [jobId]))!.remaining_requests, 3);
      assert.equal((await runPendingJobs(env.deps, { trigger: 'manual', targetJobId: jobId })).completed, 1);
      assert.deepEqual(env.calls.map(call => call.url), ['/v1/ai/recognitions']);
      assert.equal(await env.deps.files.sha256(photo.relative_path), photo.sha256);
    } finally { reopened.close(); }
  } finally { env.cleanup(); }
});
