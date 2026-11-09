import { createRecognitionConsentIntent } from '../src/application/recognitionConsentIntent.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { prepareRetest } from '../src/application/keySetup.ts';
import { createMealAppend } from '../src/application/mealAppend.ts';
import { authorizeJobs, claimNextJob, queueMealCorrection, reserveRequest, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { REPLACE_PREFIX } from '../src/infrastructure/persistence/replacePhotoRepository.ts';
import { createQueueTriggers } from '../src/app/queueTriggers.ts';
import { isSingleRequestTestMode, parseSingleRequestFlag } from '../src/config/featureFlags.ts';
import { appendConsentText, captureConsentNote, privacySendLine, retryDialogNotice, SINGLE_REQUEST_NOTICE } from '../src/features/meals/consentCopy.ts';
import { makeEnv, okCompletion, openNodeDb, TEST_KEY, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

const SERVER_ERROR = { status: 500, body: JSON.stringify({ error: { message: 'server error' } }) };
const RATE_LIMITED = { status: 429, body: JSON.stringify({ error: { message: 'rate limited' } }) };

type Env = Awaited<ReturnType<typeof makeEnv>>;
async function verified(env: Env): Promise<string> {
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
  return (await env.deps.keys.verifiedInstance())!;
}
async function photo(env: Env, name: string, extra: Partial<Parameters<typeof submitPhoto>[1]> = {}) {
  return submitPhoto(env.deps, {
    clientOpId: name,
    sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'camera', width: 10, height: 10,
    recognizeWithConsent: true, ...extra,
  });
}
async function firstJob(env: Env) {
  const rows = await env.deps.db.getAllAsync<{ job_id: string; meal_id: string }>(
    'SELECT j.id AS job_id, m.id AS meal_id FROM ai_jobs j JOIN meals m ON m.id=j.meal_id ORDER BY j.created_at LIMIT 1');
  return rows[0]!;
}
async function jobRow(env: Env, jobId: string) {
  return env.deps.db.getFirstAsync<{ state: string; attempts: number; next_attempt_at: number | null; last_error_class: string | null }>(
    'SELECT state,attempts,next_attempt_at,last_error_class FROM ai_jobs WHERE id=?', [jobId]);
}
async function consentRow(env: Env, jobId: string) {
  return env.deps.db.getFirstAsync<{ state: string; remaining_requests: number; allowed_requests: number }>(
    'SELECT state,remaining_requests,allowed_requests FROM job_cost_consents WHERE job_id=?', [jobId]);
}
async function restart(env: Env) {
  env.nodeDb.close();
  const reopened = await openNodeDb(env.dbPath);
  env.deps = { ...env.deps, db: reopened.db };
  env.nodeDb = reopened;
}
async function noExtraAfter(env: Env, calls: number, single = true) {
  env.clock.t += 30_000;
  await runPendingJobs(env.deps, { trigger: 'due_check', singleRequest: single });
  await runPendingJobs(env.deps, { trigger: 'app_resume', singleRequest: single });
  await runPendingJobs(env.deps, { trigger: 'network_restored', singleRequest: single });
  assert.equal(env.calls.length, calls);
}

test('P2-1 actual build-mode consent budgets agree with recovery in both profiles', () => {
  for (const flag of ['false', 'true']) {
    const env: NodeJS.ProcessEnv = { ...process.env, EXPO_PUBLIC_SINGLE_REQUEST_TEST: flag, REMEDIATION_CONSENT_FIXTURE: '1' };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--test', '--test-name-pattern=P2-1 budget fixture', fileURLToPath(import.meta.url)], {
      env, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /pass 1/);
  }
});

test('P2-1 budget fixture', { skip: !process.env.REMEDIATION_CONSENT_FIXTURE }, async () => {
  const budget = process.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST === 'true' ? 1 : 3;
  const env = await makeEnv();
  try {
    await verified(env);
    const { mealId } = await photo(env, 'budget.jpg');
    const { job_id: jobId } = await firstJob(env);
    const unspent = { state: 'granted', allowed_requests: budget, remaining_requests: budget };
    assert.deepEqual({ ...await consentRow(env, jobId) }, unspent);
    await restart(env);
    assert.deepEqual((await prepareRetest(env.deps)).resumable, { taskCount: 1, remainingRequests: budget });
    if (budget === 1) {
      await env.deps.db.runAsync('UPDATE job_cost_consents SET allowed_requests=3,remaining_requests=3');
      assert.equal((await prepareRetest(env.deps)).resumable.remainingRequests, 1);
    }
    const appendActions = createMealAppend({ ...env.deps, verifiedKeyInstance: () => env.deps.keys.verifiedInstance() });
    await appendActions.authorizeRetryJob({ intent: createRecognitionConsentIntent(), jobId });
    assert.deepEqual({ ...await consentRow(env, jobId) }, unspent);
    env.deps.isOnline = async () => false;
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0);
    assert.deepEqual({ ...await consentRow(env, jobId) }, unspent);
    env.deps.isOnline = async () => true;
    await runPendingJobs(env.deps);
    const added = await appendMealPhoto(env.deps, { mealId, clientOpId: 'budget-append',
      sourceUri: await writeFakePhoto(env.srcDir, 'budget-append.jpg', 3072), captureSource: 'library', width: 10, height: 10 });
    await appendActions.authorizeAppendJob({ intent: createRecognitionConsentIntent(), mealId, jobId: added.jobId, assertCurrent: () => {} });
    assert.deepEqual({ ...await consentRow(env, added.jobId) }, unspent);
    await runPendingJobs(env.deps);
    await appendActions.resolvePendingAppend({ mealId, jobId: added.jobId, indices: [0] });
    const target = await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM meal_photos WHERE meal_id=? ORDER BY id LIMIT 1', [mealId]);
    env.clock.t++;
    await appendActions.queueCorrection({ intent: createRecognitionConsentIntent(), mealId, description: '请重新估算', targetPhotoId: target?.id });
    const correction = await env.deps.db.getFirstAsync<{ id: string }>(
      'SELECT id FROM ai_jobs WHERE idempotency_key LIKE ? ORDER BY created_at DESC LIMIT 1', [REPLACE_PREFIX + '%']);
    assert.ok(correction);
    assert.deepEqual({ ...await consentRow(env, correction.id) }, unspent);
    assert.equal(env.calls.length, 2);
    if (budget === 1) {
      env.setResponder(async () => SERVER_ERROR);
      await runPendingJobs(env.deps, { singleRequest: false });
      assert.equal((await jobRow(env, correction.id))?.state, 'failed_final');
      await noExtraAfter(env, 3, false);
    }
  } finally { env.cleanup(); }
});

test('FIX2 fee-confirmation replays across network and restart in both build modes', () => {
  for (const flag of ['false', 'true']) {
    const env: NodeJS.ProcessEnv = { ...process.env, EXPO_PUBLIC_SINGLE_REQUEST_TEST: flag, REMEDIATION_CONSENT_FIXTURE: '1' };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--test', '--test-name-pattern=FIX2 replay fixture', fileURLToPath(import.meta.url)], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /pass 1/);
  }
});

test('FIX2 replay fixture', { skip: !process.env.REMEDIATION_CONSENT_FIXTURE }, async () => {
  for (const outcome of ['http500', 'success', 'uncertain'] as const) {
    const env = await makeEnv();
    try {
      await verified(env);
      await photo(env, `replay-${outcome}.jpg`, { recognizeWithConsent: undefined });
      const { job_id: jobId } = await firstJob(env);
      const actions = () => createMealAppend({ ...env.deps, verifiedKeyInstance: () => env.deps.keys.verifiedInstance() });
      const intent = createRecognitionConsentIntent();
      const confirm = () => actions().authorizeRetryJob({ intent, jobId, assertCurrent: () => {} });
      assert.deepEqual(await Promise.all([confirm(), confirm()]), [1, 0]);
      const started = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      env.setResponder(async () => {
        started.resolve();
        await release.promise;
        if (outcome === 'uncertain') throw new Error('connection lost after invocation');
        return outcome === 'success' ? okCompletion(VALID_RECOGNITION) : SERVER_ERROR;
      });
      const first = runPendingJobs(env.deps);
      await started.promise;
      const during = confirm();
      release.resolve();
      await first;
      assert.equal(await during, 0);
      const after = await consentRow(env, jobId);
      assert.equal(await confirm(), 0);
      assert.deepEqual(await consentRow(env, jobId), after);
      assert.equal(env.calls.length, 1);
      if (outcome === 'uncertain') assert.equal(after?.state, 'delivery_uncertain');
      if (outcome === 'success') assert.equal((await jobRow(env, jobId))?.state, 'completed');
      await restart(env);
      assert.equal(await confirm(), 0);
      await runPendingJobs(env.deps, { trigger: 'app_start' });
      assert.equal(env.calls.length, 1);
      if (outcome !== 'success') {
        env.clock.t++;
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
        assert.equal(await actions().authorizeRetryJob({ intent: createRecognitionConsentIntent(), jobId }), 1);
        await runPendingJobs(env.deps);
        assert.equal(env.calls.length, 2);
      }
    } finally { env.cleanup(); }
  }
});

test('1/2 HTTP 500 与 429：单次模式只发一次并直接 failed_final', async () => {
  for (const [name, response] of [['500', SERVER_ERROR], ['429', RATE_LIMITED]] as const) {
    const env = await makeEnv();
    try {
      await verified(env); await photo(env, `${name}.jpg`);
      const job = await firstJob(env);
      env.setResponder(async () => response);
      await runPendingJobs(env.deps, { singleRequest: true });
      assert.equal(env.calls.length, 1);
      const row = (await jobRow(env, job.job_id))!;
      assert.equal(row.state, 'failed_final');
      assert.equal(row.attempts, 1);
      assert.equal(row.next_attempt_at, null);
      const consent = await consentRow(env, job.job_id);
      assert.equal(consent?.remaining_requests, 0, '首次预留后不留自动重试额度');
      await noExtraAfter(env, 1);
    } finally { env.cleanup(); }
  }
});

test('3 终止状态与历史 retry_wait 授权重启后都不额外发送', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await photo(env, 'restart.jpg');
    const job = await firstJob(env);
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps, { singleRequest: true });
    assert.equal((await jobRow(env, job.job_id))!.state, 'failed_final');
    env.clock.t += 30_000;
    await restart(env);
    await runPendingJobs(env.deps, { trigger: 'app_start', singleRequest: true });
    assert.equal(env.calls.length, 1, '重启不得追加请求');

    // 模拟历史遗留：任务已处于 retry_wait、授权仍是旧的 3 次预算。
    await env.deps.db.runAsync("UPDATE ai_jobs SET state='retry_wait',attempts=1,next_attempt_at=? WHERE id=?", [env.clock.t, job.job_id]);
    await env.deps.db.runAsync("UPDATE job_cost_consents SET remaining_requests=3,state='granted' WHERE job_id=?", [job.job_id]);
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps, { trigger: 'app_start', singleRequest: true });
    assert.equal(env.calls.length, 2, '历史 3 次授权也只允许一次实际发送');
    assert.equal((await consentRow(env, job.job_id))?.remaining_requests, 0);
    assert.equal((await jobRow(env, job.job_id))!.state, 'failed_final');
    await noExtraAfter(env, 2);
  } finally { env.cleanup(); }
});

test('4/5/6 断网重连、前后台恢复、30 秒心跳都不额外发送', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await photo(env, 'triggers.jpg');
    const job = await firstJob(env);
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps, { singleRequest: true });
    assert.equal(env.calls.length, 1);
    env.clock.t += 30_000;
    const triggers = createQueueTriggers(
      async t => { await runPendingJobs(env.deps, { trigger: t, singleRequest: true }); }, 'active');
    await triggers.appState('background'); await triggers.appState('active');
    await triggers.network(false); await triggers.network(true);
    await runPendingJobs(env.deps, { trigger: 'due_check', singleRequest: true });
    assert.equal(env.calls.length, 1);
    assert.equal((await jobRow(env, job.job_id))!.state, 'failed_final');
  } finally { env.cleanup(); }
});

test('7 delivery_uncertain 保持 0 次追加，人工重新授权后最多新增一次', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env); await photo(env, 'uncertain.jpg');
    const job = await firstJob(env);
    env.setResponder(async () => { throw new TypeError('Network request failed'); });
    await runPendingJobs(env.deps, { singleRequest: true });
    assert.equal(env.calls.length, 1);
    const consent = await consentRow(env, job.job_id);
    assert.equal(consent?.state, 'delivery_uncertain');
    await noExtraAfter(env, 1);

    await authorizeJobs(env.deps.db, [job.job_id], instance, env.clock.t, 'manual');
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps, { trigger: 'manual', singleRequest: true });
    assert.equal(env.calls.length, 2);
    assert.equal((await jobRow(env, job.job_id))!.state, 'failed_final');
    assert.equal((await consentRow(env, job.job_id))?.remaining_requests, 0);
    await noExtraAfter(env, 2);
  } finally { env.cleanup(); }
});

test('8 同一授权重复点击与并发队列只发一次', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env); await photo(env, 'double.jpg');
    const job = await firstJob(env);
    await authorizeJobs(env.deps.db, [job.job_id], instance, env.clock.t, 'manual');
    await authorizeJobs(env.deps.db, [job.job_id], instance, env.clock.t, 'manual');
    await Promise.all([
      runPendingJobs(env.deps, { singleRequest: true }),
      runPendingJobs(env.deps, { singleRequest: true }),
      runPendingJobs(env.deps, { singleRequest: true }),
    ]);
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

test('9 追加照片遵守同样的单次限制', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env);
    const { mealId } = await photo(env, 'append-base.jpg');
    await runPendingJobs(env.deps, { singleRequest: true });
    assert.equal(env.calls.length, 1);
    const appended = await appendMealPhoto(env.deps, { mealId, clientOpId: 'append-2',
      sourceUri: await writeFakePhoto(env.srcDir, 'append-2.jpg'), captureSource: 'camera', width: 10, height: 10 });
    await authorizeJobs(env.deps.db, [appended.jobId], instance, env.clock.t, 'manual');
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps, { singleRequest: true });
    assert.equal(env.calls.length, 2);
    assert.equal((await jobRow(env, appended.jobId))!.state, 'failed_final');
    await noExtraAfter(env, 2);
  } finally { env.cleanup(); }
});

test('10 首次识别、补记与局部纠正使用同一预留限制', async () => {
  // 补记：与首次识别共用 submitPhoto，只替换统计日期来源。
  const backfill = await makeEnv();
  try {
    await verified(backfill);
    await photo(backfill, 'backfill.jpg', { capturedAtUtc: Date.UTC(2026, 9, 25, 16, 0), captureTzOffsetMin: 480 });
    backfill.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(backfill.deps, { singleRequest: true });
    assert.equal(backfill.calls.length, 1);
    assert.equal((await jobRow(backfill, (await firstJob(backfill)).job_id))!.state, 'failed_final');
    await noExtraAfter(backfill, 1);
  } finally { backfill.cleanup(); }

  const correction = await makeEnv();
  try {
    const instance = await verified(correction);
    correction.setResponder(async () => okCompletion(VALID_RECOGNITION));
    const { mealId } = await photo(correction, 'correction-base.jpg');
    await runPendingJobs(correction.deps, { singleRequest: true });
    assert.equal(correction.calls.length, 1);
    await queueMealCorrection(correction.deps.db, { mealId, jobId: 'correction-job', description: '请重新估算',
      promptVersion: 'test', now: correction.clock.t, keyInstanceId: instance });
    correction.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(correction.deps, { trigger: 'manual', singleRequest: true });
    assert.equal(correction.calls.length, 2);
    const row = await correction.deps.db.getFirstAsync<{ state: string; attempts: number }>(
      "SELECT state,attempts FROM ai_jobs WHERE id='correction-job'");
    assert.equal(row?.state, 'failed_final');
    assert.equal(row?.attempts, 1);
    const consent = await correction.deps.db.getFirstAsync<{ remaining_requests: number }>(
      "SELECT remaining_requests FROM job_cost_consents WHERE job_id='correction-job'");
    assert.equal(consent?.remaining_requests, 0);
    await noExtraAfter(correction, 2);
  } finally { correction.cleanup(); }
});

test('11 四个独立任务全部 500 时总共只发四次', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    for (let i = 0; i < 4; i++) await photo(env, `four-${i}.jpg`);
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps, { singleRequest: true, maxJobs: 10 });
    assert.equal(env.calls.length, 4);
    const rows = await env.deps.db.getAllAsync<{ state: string; attempts: number }>('SELECT state,attempts FROM ai_jobs ORDER BY created_at');
    assert.equal(rows.every(r => r.state === 'failed_final' && r.attempts === 1), true);
    const consents = await env.deps.db.getAllAsync<{ remaining_requests: number }>('SELECT remaining_requests FROM job_cost_consents');
    assert.equal(consents.every(c => c.remaining_requests === 0), true);
    env.clock.t += 30_000;
    await runPendingJobs(env.deps, { trigger: 'due_check', singleRequest: true });
    env.clock.t += 120_000;
    await runPendingJobs(env.deps, { trigger: 'app_resume', singleRequest: true });
    assert.equal(env.calls.length, 4, '不再有第二次/第三次请求');
  } finally { env.cleanup(); }
});

test('12 用户明确重新授权后最多新增一次请求', async () => {
  const env = await makeEnv();
  try {
    const instance = await verified(env); await photo(env, 'reauth.jpg');
    const job = await firstJob(env);
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps, { singleRequest: true });
    assert.equal(env.calls.length, 1);
    await authorizeJobs(env.deps.db, [job.job_id], instance, env.clock.t, 'manual');
    await runPendingJobs(env.deps, { trigger: 'manual', singleRequest: true });
    assert.equal(env.calls.length, 2);
    assert.equal((await jobRow(env, job.job_id))!.state, 'failed_final');
    await noExtraAfter(env, 2);
  } finally { env.cleanup(); }
});

test('13 生产模式保持原有 3 次重试策略', async () => {
  const env = await makeEnv();
  try {
    await verified(env); await photo(env, 'production.jpg');
    const job = await firstJob(env);
    env.setResponder(async () => SERVER_ERROR);
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 1);
    assert.equal((await jobRow(env, job.job_id))!.state, 'retry_wait');
    env.clock.t += 30_000;
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 2);
    env.clock.t += 120_000;
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 3);
    const row = (await jobRow(env, job.job_id))!;
    assert.equal(row.state, 'failed_final');
    assert.equal(row.attempts, 3);
  } finally { env.cleanup(); }
});

test('14 Key 暂停、not_sent 退额与数据库事务失败不破坏授权状态', async () => {
  const paused = await makeEnv();
  try {
    await verified(paused); await photo(paused, 'paused.jpg');
    const job = await firstJob(paused);
    await setKeyPauseReason(paused.deps.db, 'auth');
    await runPendingJobs(paused.deps, { singleRequest: true });
    assert.equal(paused.calls.length, 0);
    assert.equal((await jobRow(paused, job.job_id))!.state, 'queued');
    assert.equal((await consentRow(paused, job.job_id))?.remaining_requests, 3);
  } finally { paused.cleanup(); }

  const notSent = await makeEnv();
  try {
    await verified(notSent); await photo(notSent, 'not-sent.jpg');
    const job = await firstJob(notSent);
    notSent.deps.fetchImpl = undefined;
    const result = await runPendingJobs(notSent.deps, { singleRequest: true });
    assert.equal(result.stopReason, 'transport_blocked');
    assert.equal(notSent.calls.length, 0);
    const consent = await consentRow(notSent, job.job_id);
    assert.equal(consent?.state, 'granted');
    assert.equal(consent?.remaining_requests, 1, '未发送请求退回一次额度，仍保持授权');
    const attempt = await notSent.deps.db.getAllAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts');
    assert.deepEqual(attempt.map(a => a.outcome), ['not_sent']);
    assert.equal((await jobRow(notSent, job.job_id))!.attempts, 0);
  } finally { notSent.cleanup(); }

  const broken = await makeEnv();
  try {
    const instance = await verified(broken); await photo(broken, 'db-fail.jpg');
    const job = await firstJob(broken);
    const claimed = await claimNextJob(broken.deps.db, broken.clock.t, instance, true);
    assert.ok(claimed);
    const brokenDb = {
      ...broken.deps.db,
      transaction: (task: Parameters<typeof broken.deps.db.transaction>[0]) => broken.deps.db.transaction(async tx => task({
        ...tx,
        runAsync: async (sql: string, params?: unknown[]) => {
          if (sql.includes('remaining_requests')) throw new Error('fixture transaction failure');
          return tx.runAsync(sql, params as never);
        },
      } as typeof tx)),
    };
    await assert.rejects(reserveRequest(brokenDb, job.job_id, instance, broken.clock.t, true, undefined, true));
    assert.equal((await consentRow(broken, job.job_id))?.remaining_requests, 3);
    assert.equal((await broken.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_request_attempts'))?.n, 0);
    assert.equal(broken.calls.length, 0);
  } finally { broken.cleanup(); }
});

test('15 开关默认关闭、严格解析，且测试/生产文案互不残留', () => {
  assert.equal(parseSingleRequestFlag(undefined), false);
  assert.equal(parseSingleRequestFlag('false'), false);
  assert.equal(parseSingleRequestFlag('1'), false);
  assert.equal(parseSingleRequestFlag('TRUE'), false);
  assert.equal(parseSingleRequestFlag('true'), true);
  assert.equal(isSingleRequestTestMode(), false, '测试进程未设置构建变量，默认生产模式');

  const single = retryDialogNotice(true);
  assert.equal(single, SINGLE_REQUEST_NOTICE);
  assert.equal(single.includes('最多自动重试 2 次'), false);
  assert.equal(retryDialogNotice(false), '首次请求可能收费，最多自动重试 2 次，每次重试也可能收费。');
  assert.equal(captureConsentNote(false), '发送这张照片给 DeepSeek；首次请求可能收费，最多自动重试两次，每次都可能收费。');
  assert.equal(captureConsentNote(true).includes('最多自动重试'), false);
  assert.equal(appendConsentText(false, true), '上次请求可能已送达，继续识别可能重复收费。');
  assert.equal(appendConsentText(true, true).includes('本次确认仅发送 1 次请求'), true);
  assert.equal(privacySendLine(false).includes('最多自动重试两次'), true);
  assert.equal(privacySendLine(true).includes('最多发送 1 次请求'), true);

  const eas = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8'));
  assert.equal(eas.build.preview.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST, 'false');
  assert.equal(eas.build['native-test'].env.EXPO_PUBLIC_SINGLE_REQUEST_TEST, 'false');
  assert.equal(eas.build['single-request'].env.EXPO_PUBLIC_SINGLE_REQUEST_TEST, 'true');
  assert.match(readFileSync(new URL('../plugins/withAndroidBuildSize.cjs', import.meta.url), 'utf8'), /EAS_BUILD_PROFILE === 'single-request'/);
});

test('explicit automatic recognition targets one job and never wakes historical grants', async () => {
  const env = await makeEnv();
  try {
    const old = await photo(env, 'old-auto.jpg', { recognizeWithConsent: undefined });
    const current = await photo(env, 'current-auto.jpg', { recognizeWithConsent: undefined });
    const targetJobId = current.jobId!;
    assert.equal((await runPendingJobs(env.deps, { targetJobId })).stopReason, 'no_key');
    const key = await verified(env);
    // An opt-out left by an older release no longer blocks explicit new operations.
    await env.deps.db.runAsync("INSERT INTO app_settings (key,value) VALUES ('automatic_photo_recognition_key_instance','disabled')");
    await authorizeJobs(env.deps.db, [old.jobId!], key, env.clock.t, 'manual');

    env.online.v = false;
    assert.equal((await runPendingJobs(env.deps, { targetJobId })).stopReason, 'offline');
    assert.equal(env.calls.length, 0);
    env.online.v = true;
    await restart(env);
    for (const trigger of ['app_start', 'network_restored', 'app_resume', 'due_check']) {
      await runPendingJobs(env.deps, { localOnly: true, trigger });
    }
    assert.equal(env.calls.length, 0);
    env.setResponder(async () => SERVER_ERROR);
    const first = runPendingJobs(env.deps, { targetJobId });
    const duplicate = runPendingJobs(env.deps, { targetJobId });
    await Promise.all([first, duplicate]);
    assert.equal(env.calls.length, 1);
    assert.equal((await jobRow(env, targetJobId))?.state, 'failed_final');
    assert.equal((await jobRow(env, old.jobId!))?.attempts, 0);
    await runPendingJobs(env.deps, { localOnly: true, trigger: 'network_restored' });
    assert.equal(env.calls.length, 1);
    await setKeyPauseReason(env.deps.db, 'auth');
    await restart(env);
    assert.equal((await runPendingJobs(env.deps, { targetJobId })).stopReason, 'key_paused');
    await setKeyPauseReason(env.deps.db, null);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    assert.equal((await runPendingJobs(env.deps, { targetJobId })).completed, 1);
    assert.equal(env.calls.length, 2);
  } finally { env.cleanup(); }
});

test('rerecognition updates one meal revision and preserves it on a subsequent failure', async () => {
  const env = await makeEnv();
  try {
    await verified(env);
    const saved = await photo(env, 'rerecognize.jpg', { recognizeWithConsent: undefined });
    await runPendingJobs(env.deps, { targetJobId: saved.jobId! });
    const active = () => env.deps.db.getAllAsync<{ meal_revision: number; kcal_est: number }>("SELECT meal_revision,kcal_est FROM food_items WHERE status='active'");
    const initial = await active();
    assert.equal(initial.length, 1);
    for (const fail of [false, true]) {
      env.clock.t++;
      const jobId = env.deps.newId();
      await queueMealCorrection(env.deps.db, { mealId: saved.mealId, jobId, description: '', rerecognize: true,
        keyInstanceId: '', now: env.clock.t, promptVersion: 'fixture' });
      if (fail) env.setResponder(async () => SERVER_ERROR);
      await runPendingJobs(env.deps, { targetJobId: jobId });
      assert.deepEqual((await active()).map(row => ({ ...row })), [{ meal_revision: 3, kcal_est: 195 }]);
    }
    assert.equal(env.calls.length, 3);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM meals'))?.n, 1);
  } finally { env.cleanup(); }
});
