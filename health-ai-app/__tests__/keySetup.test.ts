/**
 * W1-11 Key 费用安全（P0）：取消不发请求、测试失败不算已验证、替换失败保留原 Key、
 * 连点只发一次、Key 不进日志和数据库、未验证时不自动识别。全部用假 fetch，不发真实请求。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { scanForKeyLeak, startupRecovery } from '../src/application/keyAndMaintenance.ts';
import { confirmKeySetup, prepareKeySetup, prepareRetest, readKeyStatus, resolveAuthorizedQueueResume, retestSavedKey } from '../src/application/keySetup.ts';
import { callDeepSeekChat } from '../src/infrastructure/deepseek/client.ts';
import { buildVisionRequestBody } from '../src/infrastructure/deepseek/visionRequest.ts';
import { getLogEntries } from '../src/infrastructure/logging/logger.ts';
import { authorizeJobs, getKeyPauseReason, listActiveMeals, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { API_KEY_STORAGE_KEY, API_KEY_VERIFIED_STORAGE_KEY } from '../src/infrastructure/secrets/apiKeyStore.ts';
import { hangUntilAborted, makeEnv, okCompletion, openNodeDb, writeFakePhoto, TEST_KEY, VALID_RECOGNITION, type TestEnv } from './helpers/nodeAdapters.ts';

const OTHER_KEY = 'sk-test0000000000000000000000000002';
const UNRELIABLE = JSON.stringify({ food_items: [], shared_plate_or_portion_ambiguous: false, unreliable_image: true, uncertainty_notes: ['合成测试图'] });
const agreed = { agreed: true } as const;

async function withEnv(fn: (env: TestEnv) => Promise<void>) {
  const env = await makeEnv();
  try { await fn(env); } finally { env.cleanup(); }
}
async function queuePhoto(env: TestEnv, name: string, authorized = false) {
  const src = await writeFakePhoto(env.srcDir, name);
  await submitPhoto(env.deps, { clientOpId: `op-${name}`, sourceUri: src, captureSource: 'camera', width: 10, height: 10, capturedAtUtc: null,
    recognizeWithConsent: authorized ? true : undefined });
}

test('准备阶段只查真实排队数量，不发请求、不保存', async () => withEnv(async (env) => {
  await queuePhoto(env, 'a.jpg'); await queuePhoto(env, 'b.jpg');
  const p = await prepareKeySetup(env.deps, TEST_KEY);
  assert.deepEqual(p, { ok: true, pending: 2, replacing: false });
  assert.equal(env.calls.length, 0);
  assert.equal(env.secrets.dump().size, 0, '取消（不调用确认）时 Key 不保存');
  const bad = await prepareKeySetup(env.deps, 'short');
  assert.equal(bad.ok, false);
}));

test('同意后测试成功：仅保存并验证 Key；不由测试确认启动队列', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await setKeyPauseReason(env.deps.db, 'auth');
  const r = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.equal(r.kind, 'verified');
  assert.equal(env.calls.length, 1, '只发一次测试请求');
  assert.equal(env.secrets.dump().get(API_KEY_STORAGE_KEY), TEST_KEY);
  assert.ok(env.secrets.dump().get(API_KEY_VERIFIED_STORAGE_KEY));
  assert.equal(await getKeyPauseReason(env.deps.db), null);
  assert.equal((await readKeyStatus(env.deps)).kind, 'verified');
  assert.equal((await runPendingJobs(env.deps)).completed, 0);
  assert.equal(env.calls.length, 1, 'Key 测试确认只发送内置测试请求');
  const body = env.calls[0]!.body as { messages: { content: unknown }[] };
  assert.match(JSON.stringify(body.messages), /data:image\/jpeg;base64,/, '测试用的是内置测试图，走同一个视觉请求协议');
}));

test('重测取消恢复：队列保持暂停；单独确认后并发触发只处理一次', async () => withEnv(async (env) => {
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const instance = (await env.deps.keys.verifiedInstance())!;
  await queuePhoto(env, 'resume-old-authorized.jpg', true);
  await setKeyPauseReason(env.deps.db, 'auth');
  env.setResponder(async () => okCompletion(UNRELIABLE));

  const preview = await prepareRetest(env.deps);
  assert.deepEqual(preview.resumable, { taskCount: 1, remainingRequests: 3 });
  const tested = await retestSavedKey(env.deps, agreed);
  assert.equal(tested.kind, 'verified');
  if (tested.kind !== 'verified') return;
  assert.deepEqual(tested.resumable, { taskCount: 1, remainingRequests: 3 });
  assert.equal(env.calls.length, 1, 'Key 测试只发一次请求');
  assert.equal(await getKeyPauseReason(env.deps.db), 'awaiting_resume_confirmation');
  assert.equal((await readKeyStatus(env.deps)).kind, 'awaiting_resume');
  assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
  assert.equal(env.calls.length, 1, '测试成功本身没有恢复餐食任务');

  const cancelled = await resolveAuthorizedQueueResume(env.deps, 'later');
  assert.deepEqual(cancelled, { kind: 'deferred' });
  assert.equal(await getKeyPauseReason(env.deps.db), 'awaiting_resume_confirmation', '稍后保留持久暂停');
  assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
  assert.equal(env.calls.length, 1, '取消恢复不触发任务请求');

  await resolveAuthorizedQueueResume(env.deps, 'continue');
  assert.equal(await getKeyPauseReason(env.deps.db), null);
  env.setResponder(async () => okCompletion(VALID_RECOGNITION));
  const [a, b] = await Promise.all([
    runPendingJobs(env.deps, { trigger: 'manual' }), runPendingJobs(env.deps, { trigger: 'automatic' }),
  ]);
  assert.equal(a.completed, 1);
  assert.equal(b.completed, 1);
  assert.equal(env.calls.length, 2, '一次 Key 测试 + 一次餐食请求，并发触发不重复发送');
  const consent = await env.deps.db.getFirstAsync<{ state: string; remaining_requests: number; key_instance_id: string }>('SELECT state, remaining_requests, key_instance_id FROM job_cost_consents');
  assert.equal(consent?.state, 'granted');
  assert.equal(consent?.remaining_requests, 2);
  assert.equal(consent?.key_instance_id, instance);
}));

test('Key 无效或余额不足：不保存；替换时原 Key 不变', async () => withEnv(async (env) => {
  env.setResponder(async () => ({ status: 401, body: '{"error":{"message":"invalid"}}' }));
  const first = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.deepEqual(first, { kind: 'rejected', errorClass: 'auth', keptExisting: false });
  assert.equal(env.secrets.dump().size, 0);
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  env.setResponder(async () => ({ status: 402, body: '{"error":{"message":"Insufficient Balance"}}' }));
  const replace = await confirmKeySetup(env.deps, OTHER_KEY, agreed);
  assert.equal(replace.kind, 'rejected');
  assert.equal(env.secrets.dump().get(API_KEY_STORAGE_KEY), TEST_KEY, '原 Key 保留');
  assert.equal((await readKeyStatus(env.deps)).kind, 'verified', '原 Key 的已验证状态不受影响');
}));

test('第一次保存遇到网络失败：保存为未验证，排队照片不自动识别', async () => withEnv(async (env) => {
  await queuePhoto(env, 'c.jpg');
  env.online.v = false;
  const r = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.deepEqual(r, { kind: 'saved_unverified', errorClass: 'network' });
  assert.equal(env.calls.length, 0, '离线时不发请求');
  assert.equal((await readKeyStatus(env.deps)).kind, 'unverified');
  env.online.v = true;
  const run = await runPendingJobs(env.deps);
  assert.equal(run.stopReason, 'key_paused', '未验证的 Key 不会启动队列');
  assert.equal(env.calls.length, 0);
}));

test('开发传输门控拦截会保留准确原因，不误报为远端请求配置错误', async () => withEnv(async (env) => {
  env.deps.fetchImpl = undefined;
  const outcome = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.equal(outcome.kind, 'saved_unverified');
  if (outcome.kind === 'saved_unverified') {
    assert.equal(outcome.errorClass, 'transport_blocked');
    assert.equal(outcome.reason, '当前构建禁止真实 AI 网络请求');
  }
  assert.equal(env.calls.length, 0, '本地身份门控在 fetch 前结束');
}));

test('替换时网络失败：新 Key 不保存，原 Key 保留', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  env.setResponder(async () => { throw new Error('Network request failed'); });
  const r = await confirmKeySetup(env.deps, OTHER_KEY, agreed);
  assert.deepEqual(r, { kind: 'kept_existing', errorClass: 'network' });
  assert.equal(env.secrets.dump().get(API_KEY_STORAGE_KEY), TEST_KEY);
}));

test('返回空内容：不算已验证', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion('   '));
  const r = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.deepEqual(r, { kind: 'saved_unverified', errorClass: 'response_parse' });
  assert.equal(env.secrets.dump().get(API_KEY_VERIFIED_STORAGE_KEY), undefined);
}));

test('空盘自然语言和空食物列表均可验证请求，不依赖餐食识别结果', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion('这是一只空盘，未发现食物。'));
  assert.equal((await confirmKeySetup(env.deps, TEST_KEY, agreed)).kind, 'verified');
  assert.equal((await readKeyStatus(env.deps)).kind, 'verified');
  env.setResponder(async () => okCompletion(UNRELIABLE));
  assert.equal((await confirmKeySetup(env.deps, OTHER_KEY, agreed)).kind, 'verified');
}));

test('异常 HTTP 响应不能验证 Key，替换时保留原 Key', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  for (const body of ['null', '[]', '{', '{"choices":[]}']) {
    env.setResponder(async () => ({ status: 200, body }));
    assert.deepEqual(await confirmKeySetup(env.deps, OTHER_KEY, agreed), { kind: 'kept_existing', errorClass: 'response_parse' });
    assert.equal(await env.deps.keys.load(), TEST_KEY);
  }
}));

test('请求参数错误、限流和服务异常不冒充认证失败，替换不覆盖旧 Key', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  for (const [status, errorClass] of [[400, 'bad_request'], [422, 'invalid_params'], [429, 'rate_limited'], [500, 'server']] as const) {
    env.setResponder(async () => ({ status, body: '{}' }));
    assert.deepEqual(await confirmKeySetup(env.deps, OTHER_KEY, agreed), { kind: 'kept_existing', errorClass });
    assert.equal(await env.deps.keys.load(), TEST_KEY);
  }
}));

test('取消已中止的测试不请求也不保存；重新测试也必须同意', async () => withEnv(async (env) => {
  const c = new AbortController(); c.abort();
  assert.deepEqual(await confirmKeySetup(env.deps, TEST_KEY, agreed, c.signal), { kind: 'rejected', errorClass: 'cancelled', keptExisting: false });
  assert.equal(env.calls.length, 0);
  assert.equal(await env.deps.keys.load(), null);
  await assert.rejects(retestSavedKey(env.deps, {} as never));
  assert.equal(env.calls.length, 0);
}));

test('写入 Key 时队列不能运行；写入后异常与重启也保持暂停', async () => withEnv(async (env) => {
  await queuePhoto(env, 'crash.jpg');
  env.online.v = false;
  const originalSave = env.deps.keys.save;
  env.deps.keys.save = async (key) => {
    await originalSave(key);
    env.online.v = true;
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
    throw new Error('模拟写入后进程中断');
  };
  await assert.rejects(confirmKeySetup(env.deps, TEST_KEY, agreed));
  assert.equal(env.calls.length, 0);
  env.nodeDb.close();
  const reopened = await openNodeDb(env.dbPath);
  env.deps.db = reopened.db;
  try {
    await startupRecovery(env.deps);
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
    assert.equal(env.calls.length, 0);
  } finally { reopened.close(); }
}));

test('测试成功后写入验证标记失败，已保存 Key 仍然暂停', async () => withEnv(async (env) => {
  await queuePhoto(env, 'marker-failure.jpg');
  env.setResponder(async () => okCompletion(UNRELIABLE));
  env.deps.keys.markVerified = async () => { throw new Error('模拟安全存储失败'); };
  await assert.rejects(confirmKeySetup(env.deps, TEST_KEY, agreed));
  assert.equal(await env.deps.keys.load(), TEST_KEY);
  assert.equal(await getKeyPauseReason(env.deps.db), 'unverified');
  assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
  assert.equal(env.calls.length, 1, '只有测试请求');
}));

test('替换时验证标记写入失败，恢复旧 Key 与原验证状态', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  const originalVerifiedAt = await env.deps.keys.verifiedAt();
  const originalMarkVerified = env.deps.keys.markVerified;
  let first = true;
  env.deps.keys.markVerified = async (at) => {
    if (first) { first = false; throw new Error('模拟一次写入失败'); }
    await originalMarkVerified(at);
  };
  await assert.rejects(confirmKeySetup(env.deps, OTHER_KEY, agreed));
  assert.equal(await env.deps.keys.load(), TEST_KEY);
  assert.equal(await env.deps.keys.verifiedAt(), originalVerifiedAt);
  assert.equal(await getKeyPauseReason(env.deps.db), null);
}));

test('Key 测试不授权旧照片，单独确认后并发启动只识别一次', async () => withEnv(async (env) => {
  await queuePhoto(env, 'once.jpg');
  env.setResponder(async () => okCompletion(UNRELIABLE));
  assert.equal((await confirmKeySetup(env.deps, TEST_KEY, agreed)).kind, 'verified');
  assert.equal((await runPendingJobs(env.deps)).completed, 0);
  const job = (await listActiveMeals(env.deps.db))[0]!;
  await authorizeJobs(env.deps.db, [job.job_id], (await env.deps.keys.verifiedInstance())!, env.clock.t, 'manual');
  const [a, b] = await Promise.all([runPendingJobs(env.deps), runPendingJobs(env.deps)]);
  assert.equal(a.completed, 1);
  assert.equal(b.completed, 1);
  assert.equal(env.calls.length, 2, '一次测试与一次餐食识别');
}));

test('HTTP 超时被分类为 timeout；异常不包含 Key', async () => withEnv(async (env) => {
  env.setResponder(async (_call, signal) => hangUntilAborted(signal));
  const result = await callDeepSeekChat({ apiKey: TEST_KEY, body: buildVisionRequestBody({ base64Jpeg: 'QUJDRA==', jsonMode: false }), fetchImpl: env.deps.fetchImpl, timeoutMs: 10 });
  assert.equal(result.ok, false);
  if (!result.ok) { assert.equal(result.errorClass, 'timeout'); assert.doesNotMatch(result.message, new RegExp(TEST_KEY)); }
}));

test('连点：同一时刻只发一次测试请求', async () => withEnv(async (env) => {
  let release: () => void = () => undefined;
  env.setResponder(() => new Promise((resolve) => { release = () => resolve(okCompletion(UNRELIABLE)); }));
  const a = confirmKeySetup(env.deps, TEST_KEY, agreed);
  const b = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.equal(b.kind, 'busy');
  await new Promise((r) => setTimeout(r, 5));
  release();
  assert.equal((await a).kind, 'verified');
  assert.equal(env.calls.length, 1);
}));

test('没有确认就不能测试', async () => withEnv(async (env) => {
  await assert.rejects(confirmKeySetup(env.deps, TEST_KEY, {} as never));
  assert.equal(env.calls.length, 0);
}));

test('重新测试：成功才清除未验证；Key 无效时沿用现有暂停语义', async () => withEnv(async (env) => {
  await queuePhoto(env, 'd.jpg');
  env.online.v = false;
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.deepEqual(await prepareRetest(env.deps), {
    pending: 1, hasKey: true, resumable: { taskCount: 0, remainingRequests: 0 },
  });
  env.online.v = true;
  env.setResponder(async () => ({ status: 401, body: '{}' }));
  assert.equal((await retestSavedKey(env.deps, agreed)).kind, 'rejected');
  assert.equal(await getKeyPauseReason(env.deps.db), 'auth');
  env.setResponder(async () => okCompletion(UNRELIABLE));
  const ok = await retestSavedKey(env.deps, agreed);
  assert.equal(ok.kind, 'verified');
  assert.equal(await getKeyPauseReason(env.deps.db), null);
}));

test('旧版本保存的 Key：显示未测试，不能推断费用授权或自动识别', async () => withEnv(async (env) => {
  await env.deps.keys.save(TEST_KEY);
  assert.equal((await readKeyStatus(env.deps)).kind, 'legacy');
  await queuePhoto(env, 'e.jpg');
  const run = await runPendingJobs(env.deps);
  assert.equal(run.completed, 0);
  assert.equal(env.calls.length, 0);
}));

test('Key 不进日志和数据库', async () => withEnv(async (env) => {
  env.setResponder(async () => ({ status: 401, body: `{"error":{"message":"bad key ${OTHER_KEY}"}}` }));
  await confirmKeySetup(env.deps, OTHER_KEY, agreed);
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  const logs = JSON.stringify(getLogEntries());
  assert.doesNotMatch(logs, new RegExp(TEST_KEY));
  assert.doesNotMatch(logs, new RegExp(OTHER_KEY));
  const leak = await scanForKeyLeak(env.deps);
  assert.deepEqual(leak?.hits, []);
}));
