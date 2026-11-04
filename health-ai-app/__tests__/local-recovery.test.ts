import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { canResumeOnNetwork, createLocalReader, retryLocal, shareInitialization } from '../src/app/localRecovery.ts';
import { createSerializedDatabase, type SqlExecutor } from '../src/infrastructure/persistence/sqlDatabase.ts';
import { loadLocalSnapshot } from '../src/app/localSnapshot.ts';
import { describeMealStatus, NO_RECOGNITION } from '../src/features/meals/mealStatus.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { claimNextJob, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, TEST_KEY, writeFakePhoto } from './helpers/nodeAdapters.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

test('本机读取瞬时失败后自动重试并恢复，持续失败则有界停止', async () => {
  const published: string[] = [];
  let calls = 0;
  const delays: number[] = [];
  const reader = createLocalReader({
    load: async () => { calls += 1; return { value: calls < 3 ? '读取失败' : '已恢复', retry: calls < 3 }; },
    publish: (value) => published.push(value), onError: () => assert.fail('unexpected throw'),
    wait: async (ms) => { delays.push(ms); },
  });
  await reader.request(null);
  assert.deepEqual(published, ['读取失败', '读取失败', '已恢复']);
  assert.deepEqual(delays, [300, 1000]);
  reader.dispose();

  let attempts = 0;
  const failed = createLocalReader({ load: async () => { attempts += 1; throw new Error('offline local storage'); },
    publish: () => assert.fail('unexpected result'), onError: () => undefined, wait: async () => undefined });
  await failed.request(null);
  assert.equal(attempts, 4);
  failed.dispose();
});

test('字体变化与多次前后台请求：串行合并、旧结果不得覆盖最新结果', async () => {
  const old = deferred<{ value: string; retry: boolean }>();
  const published: string[] = [];
  const calls: string[] = [];
  let inFlight = 0; let maxInFlight = 0;
  const reader = createLocalReader({
    load: async (p: string) => { calls.push(p); inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
      const result = p === '1.0' ? await old.promise : { value: p, retry: false }; inFlight -= 1; return result; },
    publish: (value) => published.push(value), onError: () => assert.fail('unexpected throw'),
  });
  const first = reader.request('1.0');
  void reader.request('1.3'); void reader.request('background'); void reader.request('2.0');
  old.resolve({ value: '旧数据', retry: false });
  await first;
  assert.deepEqual(calls, ['1.0', '2.0']);
  assert.deepEqual(published, ['2.0']);
  assert.equal(maxInFlight, 1);
  reader.dispose();
});

test('卸载后延迟结果和重试不会更新新页面', async () => {
  const pending = deferred<{ value: string; retry: boolean }>();
  const values: string[] = [];
  const reader = createLocalReader({ load: async () => pending.promise, publish: (v) => values.push(v), onError: () => assert.fail() });
  const done = reader.request(null); reader.dispose();
  pending.resolve({ value: '旧页面', retry: true }); await done;
  await reader.request(null);
  assert.deepEqual(values, []);
});

test('初始化短暂异常可恢复，取消后不再开启新一轮初始化', async () => {
  let calls = 0;
  const value = await retryLocal(async () => { calls += 1; if (calls < 3) throw new Error('temporary'); return 'ready'; }, () => true, async () => undefined);
  assert.equal(value, 'ready'); assert.equal(calls, 3);
  let active = true; calls = 0;
  await assert.rejects(retryLocal(async () => { calls += 1; throw new Error('temporary'); }, () => active, async () => { active = false; }));
  assert.equal(calls, 1);
});

test('Key 未读取成功不是未设置：独立读取失败和 Dashboard 失败互不冒充', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    const status = env.deps.keys.status;
    env.deps.keys.status = async () => { throw new Error('secure store unavailable'); };
    const keyFailed = await loadLocalSnapshot(env.deps, false);
    assert.equal(keyFailed.value.dashboard.status, 'fulfilled');
    assert.equal(keyFailed.value.key.status, 'rejected');
    assert.equal(keyFailed.retry, true);
    const meal = describeMealStatus({ status: 'queued', recognition: NO_RECOGNITION, hasNutrition: false, photoAvailable: true, hasKey: null, keyPaused: false });
    assert.equal(meal.ai, 'AI 状态暂不可用');
    assert.doesNotMatch(meal.line, /未设置/);
    env.deps.keys.status = status;
    const tx = env.deps.db.readTransaction;
    env.deps.db.readTransaction = async () => { throw new Error('local read failed'); };
    const dashboardFailed = await loadLocalSnapshot(env.deps, false);
    assert.equal(dashboardFailed.value.dashboard.status, 'rejected');
    assert.equal(dashboardFailed.value.key.status, 'fulfilled');
    if (dashboardFailed.value.key.status === 'fulfilled') assert.notEqual(dashboardFailed.value.key.value?.kind, 'none');
    env.deps.db.readTransaction = tx;
    assert.equal((await loadLocalSnapshot(env.deps, false)).retry, false);
  } finally { env.cleanup(); }
});

test('轻量快照（心跳）不读日历与补记下限，全量快照仍然返回它们', async () => {
  const env = await makeEnv();
  try {
    const photo = await writeFakePhoto(env.srcDir, 'light.jpg');
    await submitPhoto(env.deps, { clientOpId: 'light-1', sourceUri: photo, captureSource: 'camera', width: 10, height: 10 });

    // 全量：日历源必须照旧返回，首页周条与日期选择器依赖它。
    const full = await loadLocalSnapshot(env.deps, false);
    assert.equal(full.value.recordDates?.status, 'fulfilled');
    assert.equal(full.value.dateFloorSources?.status, 'fulfilled');
    assert.equal(full.retry, false);

    // 轻量：这两项显式返回 null（调用方据此保留上一次的值），其余照常。
    const light = await loadLocalSnapshot(env.deps, false, undefined, false);
    assert.equal(light.value.recordDates, null);
    assert.equal(light.value.dateFloorSources, null);
    assert.equal(light.value.dashboard.status, 'fulfilled');
    assert.equal(light.value.key.status, 'fulfilled');
    assert.equal(light.retry, false);

    // 识别中的 2 秒心跳连 Key 状态也不读（每次读取 = 5 次 Keystore 解密）。
    let keyReads = 0;
    const status = env.deps.keys.status;
    env.deps.keys.status = async () => { keyReads += 1; return status(); };
    const noKey = await loadLocalSnapshot(env.deps, false, undefined, false, false);
    env.deps.keys.status = status;
    assert.equal(keyReads, 0);
    assert.equal(noKey.value.key.status, 'fulfilled');
    assert.equal(noKey.value.key.value, null);
    assert.equal(noKey.retry, false);
  } finally { env.cleanup(); }
});

test('并发领取即使带 validate 也只有一个成功', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const instance = (await env.deps.keys.verifiedInstance())!;
    const photo = await writeFakePhoto(env.srcDir, 'race.jpg');
    await submitPhoto(env.deps, { clientOpId: 'race-1', sourceUri: photo, captureSource: 'camera', width: 10, height: 10, recognizeWithConsent: true });

    let validations = 0;
    const validate = async () => { validations += 1; return true; };
    const [a, b] = await Promise.all([
      claimNextJob(env.deps.db, env.clock.t, instance, true, validate),
      claimNextJob(env.deps.db, env.clock.t, instance, true, validate),
    ]);
    assert.equal([a, b].filter(Boolean).length, 1);
    assert.equal(validations, 2, 'validate 在事务外各执行一次');
  } finally { env.cleanup(); }
});

test('配置变化的本机恢复只读：暂停状态与已排队任务保留，不发收费请求', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    const photo = await writeFakePhoto(env.srcDir, 'queued.jpg');
    await submitPhoto(env.deps, { clientOpId: 'local-recovery-1', sourceUri: photo, captureSource: 'camera', width: 10, height: 10, capturedAtUtc: null });
    await setKeyPauseReason(env.deps.db, 'unverified');
    const values: string[] = [];
    const reader = createLocalReader({ load: () => loadLocalSnapshot(env.deps, false), publish: (snapshot) => {
      if (snapshot.key.status === 'fulfilled' && snapshot.key.value) values.push(snapshot.key.value.kind);
    }, onError: () => assert.fail() });
    await reader.request(null); await reader.request(null); await reader.request(null);
    assert.deepEqual(values, ['unverified', 'unverified', 'unverified']);
    assert.equal(env.calls.length, 0);
    const jobs = await env.deps.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM ai_jobs WHERE state = 'queued'");
    assert.equal(jobs?.n, 1);
    reader.dispose();
  } finally { env.cleanup(); }
});

test('字体变化只读本机，后台返回时另行调度授权队列', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /state === 'active'[\s\S]*?void refresh\(deps\)/);
  assert.match(app, /\[deps, fontScale, refresh, route.name\]/);
  assert.match(app, /triggers\.appState\(state\)/);
});

test('网络恢复仅在本机读取结束且 Key 状态明确、未暂停时允许现有队列运行', () => {
  assert.equal(canResumeOnNetwork(true, true, null), false);
  assert.equal(canResumeOnNetwork(false, null, null), false);
  assert.equal(canResumeOnNetwork(false, false, null), false);
  assert.equal(canResumeOnNetwork(false, true, 'unverified'), false);
  assert.equal(canResumeOnNetwork(false, true, 'auth'), false);
  assert.equal(canResumeOnNetwork(false, true, null), true);
});

test('同一 SQLite 连接使用两个独立串行器可复现事务冲突；共享串行器不会冲突', async () => {
  const db = new DatabaseSync(':memory:');
  const raw: SqlExecutor = {
    execAsync: async (sql) => { db.exec(sql); },
    runAsync: async (sql, args = []) => ({ changes: Number(db.prepare(sql).run(...args).changes) }),
    getFirstAsync: async <T>(sql: string, args: (string | number | null)[] = []) => (db.prepare(sql).get(...args) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, args: (string | number | null)[] = []) => db.prepare(sql).all(...args) as T[],
  };
  try {
    const a = createSerializedDatabase(raw); const b = createSerializedDatabase(raw);
    const started = deferred<void>(); const gate = deferred<void>();
    const first = a.transaction(async () => { started.resolve(); await gate.promise; });
    await started.promise;
    await assert.rejects(b.transaction(async () => undefined), /transaction/i);
    gate.resolve(); await first;

    let opens = 0;
    const shared = shareInitialization(async () => { opens += 1; return createSerializedDatabase(raw); });
    const [one, two] = await Promise.all([shared(), shared()]);
    assert.equal(opens, 1); assert.equal(one, two);
    await Promise.all([one.transaction(async () => undefined), two.transaction(async () => undefined)]);
  } finally { db.close(); }
});

test('共享数据库初始化失败后允许重新初始化，不保留失败 Promise', async () => {
  let calls = 0;
  const open = shareInitialization(async () => { calls += 1; if (calls === 1) throw new Error('temporary'); return 'db'; });
  await assert.rejects(open());
  assert.equal(await open(), 'db'); assert.equal(await open(), 'db'); assert.equal(calls, 2);
});
