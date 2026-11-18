import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AccountError, createAccountHttp } from '../src/application/accounts/api.ts';
import { classifyGatewayRejection, createVisionGateway } from '../src/application/accounts/visionGateway.ts';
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
  const identity = randomUUID();
  const log: string[] = [];
  let step = 0;
  const visionGateway = createVisionGateway(() => identity, hash, async (path, _body, method) => {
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
  return { env, deps, job, log, row };
}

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
