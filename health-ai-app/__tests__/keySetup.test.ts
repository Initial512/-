/**
 * W1-11 Key 费用安全（P0）：取消不发请求、测试失败不算已验证、替换失败保留原 Key、
 * 连点只发一次、Key 不进日志和数据库、未验证时不自动识别。全部用假 fetch，不发真实请求。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { scanForKeyLeak } from '../src/application/keyAndMaintenance.ts';
import { confirmKeySetup, prepareKeySetup, prepareRetest, readKeyStatus, retestSavedKey } from '../src/application/keySetup.ts';
import { getLogEntries } from '../src/infrastructure/logging/logger.ts';
import { getKeyPauseReason, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { API_KEY_STORAGE_KEY, API_KEY_VERIFIED_STORAGE_KEY } from '../src/infrastructure/secrets/apiKeyStore.ts';
import { makeEnv, okCompletion, writeFakePhoto, TEST_KEY, type TestEnv } from './helpers/nodeAdapters.ts';

const OTHER_KEY = 'sk-test0000000000000000000000000002';
const UNRELIABLE = JSON.stringify({ food_items: [], shared_plate_or_portion_ambiguous: false, unreliable_image: true, uncertainty_notes: ['合成测试图'] });
const agreed = { agreed: true } as const;

async function withEnv(fn: (env: TestEnv) => Promise<void>) {
  const env = await makeEnv();
  try { await fn(env); } finally { env.cleanup(); }
}
async function queuePhoto(env: TestEnv, name: string) {
  const src = await writeFakePhoto(env.srcDir, name);
  await submitPhoto(env.deps, { clientOpId: `op-${name}`, sourceUri: src, captureSource: 'camera', width: 10, height: 10, capturedAtUtc: null });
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

test('同意后测试成功：保存、已验证、清除暂停；由界面启动队列', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await setKeyPauseReason(env.deps.db, 'auth');
  const r = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.equal(r.kind, 'verified');
  assert.equal(env.calls.length, 1, '只发一次测试请求');
  assert.equal(env.secrets.dump().get(API_KEY_STORAGE_KEY), TEST_KEY);
  assert.ok(env.secrets.dump().get(API_KEY_VERIFIED_STORAGE_KEY));
  assert.equal(await getKeyPauseReason(env.deps.db), null);
  assert.equal((await readKeyStatus(env.deps)).kind, 'verified');
  const body = env.calls[0]!.body as { messages: { content: unknown }[] };
  assert.match(JSON.stringify(body.messages), /data:image\/jpeg;base64,/, '测试用的是内置测试图，走同一个视觉请求协议');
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

test('替换时网络失败：新 Key 不保存，原 Key 保留', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion(UNRELIABLE));
  await confirmKeySetup(env.deps, TEST_KEY, agreed);
  env.setResponder(async () => { throw new Error('Network request failed'); });
  const r = await confirmKeySetup(env.deps, OTHER_KEY, agreed);
  assert.deepEqual(r, { kind: 'kept_existing', errorClass: 'network' });
  assert.equal(env.secrets.dump().get(API_KEY_STORAGE_KEY), TEST_KEY);
}));

test('返回结果无法解析：不算已验证', async () => withEnv(async (env) => {
  env.setResponder(async () => okCompletion('这不是 JSON'));
  const r = await confirmKeySetup(env.deps, TEST_KEY, agreed);
  assert.deepEqual(r, { kind: 'saved_unverified', errorClass: 'response_parse' });
  assert.equal(env.secrets.dump().get(API_KEY_VERIFIED_STORAGE_KEY), undefined);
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
  assert.deepEqual(await prepareRetest(env.deps), { pending: 1, hasKey: true });
  env.online.v = true;
  env.setResponder(async () => ({ status: 401, body: '{}' }));
  assert.equal((await retestSavedKey(env.deps, agreed)).kind, 'rejected');
  assert.equal(await getKeyPauseReason(env.deps.db), 'auth');
  env.setResponder(async () => okCompletion(UNRELIABLE));
  const ok = await retestSavedKey(env.deps, agreed);
  assert.equal(ok.kind, 'verified');
  assert.equal(await getKeyPauseReason(env.deps.db), null);
}));

test('旧版本保存的 Key：显示未测试，识别照常（不改变 0.1.3 用户的队列行为）', async () => withEnv(async (env) => {
  await env.deps.keys.save(TEST_KEY);
  assert.equal((await readKeyStatus(env.deps)).kind, 'legacy');
  await queuePhoto(env, 'e.jpg');
  const run = await runPendingJobs(env.deps);
  assert.equal(run.completed, 1);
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
