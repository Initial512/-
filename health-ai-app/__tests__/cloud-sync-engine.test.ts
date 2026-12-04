import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';

import { AccountError, createAccountHttp } from '../src/application/accounts/api.ts';
import { HEALTH_SYNC_CONSENT_VERSION, CloudSyncController, clearSyncBusinessData, instrumentCloudSyncWrites, type CloudSyncCleanup } from '../src/application/cloudSync.ts';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { needsNutritionPlanConfirmation } from '../src/domain/health/nutritionPlan.ts';
import { applyRemoteRecord, getSyncState, initializeSyncState, saveWeightEntry, serializeDirtyOutbox, withRemoteApplyGuard, type SyncRecord } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { cancelMeal, createMealWithPhotoAndJob, setMealType, type NewMealInput } from '../src/infrastructure/persistence/mealRepository.ts';
import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import { makeEnv, makeTempDir, openNodeDb, traceSql } from './helpers/nodeAdapters.ts';

type Call = { path: string; body: Record<string, unknown>; method: string };
type Responder = (call: Call) => Promise<unknown> | unknown;
const identity = { ownerUserId: 'owner-a', datasetId: 'dataset-a', deviceId: 'device-a' };
function weightRecord(id: string, revision = 1, weight = 70): SyncRecord {
  return { entity_type: 'weight_entry', entity_id: id, revision, deleted: false, payload: { schema_version: 1,
    weight: { id, measured_at: 100, weight_kg: weight, source: 'manual', created_at: 100, updated_at: 100, deleted_at: null } } };
}
function planRecord(id: string, previousPlanId: string | null, version = 1): SyncRecord {
  return { entity_type: 'nutrition_plan', entity_id: id, revision: 1, deleted: false, payload: { schema_version: 1, plan: {
    id, effective_at: 100, confirmed_at: 100, kcal_target: 2000, protein_g: 120, fat_g: 60, carbs_g: 240,
    method_version: 'test', profile_revision: 1, input_json: '{}', calculation_json: '{}', version,
    previous_plan_id: previousPlanId, created_at: 100, confirmation_kind: 'new',
  } } };
}
async function fixture(responder: Responder, options: { now?: { value: number }; online?: { value: boolean }; ownerCurrent?: () => boolean; debounceMs?: number; sql?: string[]; deviceId?: string; cleanup?: CloudSyncCleanup; accountScopedConsent?: boolean; ownerUserId?: string; datasetId?: string } = {}) {
  const tmp = makeTempDir('sync-engine-');
  const path = join(tmp.dir, 'data.sqlite');
  const ownerUserId = options.ownerUserId ?? identity.ownerUserId;
  const datasetId = options.datasetId ?? identity.datasetId;
  let opened = await openNodeDb(path);
  if (options.sql) opened.db = traceSql(opened.db, options.sql);
  await initializeSyncState(opened.db, { ownerUserId, datasetId, deviceId: options.deviceId ?? identity.deviceId }, 1);
  if (!options.accountScopedConsent) {
    await opened.db.runAsync("UPDATE sync_state SET privacy_version=?,consented_at=1,last_status='consent_pending' WHERE id=1", [HEALTH_SYNC_CONSENT_VERSION]);
  }
  const calls: Call[] = [];
  let sequence = 0;
  const createController = () => new CloudSyncController({ db: opened.db, ownerUserId, datasetId,
    ownerCurrent: options.ownerCurrent ?? (() => true), newId: () => `00000000-0000-4000-8000-${(++sequence).toString(16).padStart(12, '0')}`, now: () => options.now?.value ?? 1000,
    online: async () => options.online?.value ?? true, debounceMs: options.debounceMs, cleanup: options.cleanup,
    accountScopedConsent: options.accountScopedConsent, deferAutomaticStart: options.accountScopedConsent,
    authorized: async (path, body, method = 'POST') => { const call = { path, body: body as Record<string, unknown>, method }; calls.push(call); return responder(call); } });
  let closed = false;
  let controller = createController();
  return {
    tmp, calls, get opened() { return opened; }, get controller() { return controller; },
    async restart() {
      await controller.close(); opened.close();
      opened = await openNodeDb(path);
      if (options.sql) opened.db = traceSql(opened.db, options.sql);
      controller = createController();
    },
    async close() { if (closed) return; closed = true; await controller.close(); opened.close(); tmp.cleanup(); },
  };
}
function emptyBootstrap(call: Call, generation = 1) {
  return { snapshot_id: '00000000-0000-4000-8000-000000000001', generation, cursor: 0, records: [], next_offset: null };
}
function emptyPull(call: Call, generation = 1) {
  return { generation, changes: [], next_cursor: call.body.cursor, has_more: false };
}

function fakeSyncClock(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = () => new Promise<void>(resolve => setImmediate(resolve));
  const settle = async () => { for (let i = 0; i < 200; i++) await turn(); };
  return async (ms: number) => {
    if (ms === 0) t.mock.timers.tick(0);
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      t.mock.timers.tick(Math.min(1000, ms - elapsed));
      await turn();
    }
    await settle();
  };
}

test('前台空闲同步按 30/60/120/300 秒退避，十分钟 pull 从 21 次降至 5 次', async t => {
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  });
  const advance = fakeSyncClock(t);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  try {
    await f.opened.db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    assert.equal(pulls(), 1);
    await advance(29_999); assert.equal(pulls(), 1);
    await advance(1); assert.equal(pulls(), 2);
    await advance(59_999); assert.equal(pulls(), 2);
    await advance(1); assert.equal(pulls(), 3);
    await advance(120_000); assert.equal(pulls(), 4);
    await advance(300_000); assert.equal(pulls(), 5);
    await advance(90_000); assert.equal(pulls(), 5, '后续空闲周期保持 300 秒，不退回固定 30 秒');
  } finally { await f.close(); }
});

test('本地写入、前台和手动同步立即唤醒，后台及旧账号实例不保留定时器', async t => {
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    if (call.path === '/v1/sync/push') {
      const operations = call.body.operations as { operation_id: string }[];
      return { generation: 1, results: operations.map(operation => ({ operation_id: operation.operation_id,
        status: 'accepted', entity_type: 'weight_entry', entity_id: 'idle-weight', revision: 1 })) };
    }
    throw new Error(`unexpected ${call.path}`);
  }, { debounceMs: 0 });
  const advance = fakeSyncClock(t);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  const pushes = () => f.calls.filter(call => call.path === '/v1/sync/push').length;
  try {
    await f.opened.db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    await advance(30_000);
    assert.equal(pulls(), 2);
    await saveWeightEntry(f.opened.db, { id: 'idle-weight', measuredAt: 100, weightKg: 68, now: 100 });
    f.controller.notifyLocalChange();
    await advance(0);
    assert.equal(pushes(), 1);
    assert.equal(pulls(), 3);

    f.controller.pause();
    await advance(600_000);
    assert.equal(pulls(), 3, '后台不得继续空闲 pull');
    f.controller.start();
    await advance(0);
    assert.equal(pulls(), 4, '切回前台应立即同步');
    await f.controller.runNow('manual');
    assert.equal(pulls(), 5, '手动同步不等待空闲定时器');
    await f.controller.close();
    await advance(600_000);
    assert.equal(pulls(), 5, '关闭旧账号实例后不得继续请求');
  } finally { await f.close(); }
});

test('在途业务写入于 pause 后提交时保持后台静默，回前台再同步', async t => {
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    if (call.path === '/v1/sync/push') {
      const operations = call.body.operations as Record<string, unknown>[];
      return { generation: 1, results: operations.map(operation => ({ ...operation, status: 'accepted', revision: 1 })) };
    }
    throw new Error(`unexpected ${call.path}`);
  }, { debounceMs: 0 });
  const advance = fakeSyncClock(t);
  const calls = (path: string) => f.calls.filter(call => call.path === path).length;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let pauseBeforeCommit = true;
  const run = f.opened.db.runAsync.bind(f.opened.db);
  f.opened.db.runAsync = async (sql, params) => {
    if (pauseBeforeCommit && sql.startsWith('INSERT INTO weight_entries')) {
      pauseBeforeCommit = false;
      entered.resolve();
      await release.promise;
    }
    return run(sql, params);
  };
  const businessDb = instrumentCloudSyncWrites(f.opened.db, () => f.controller.notifyLocalChange());
  try {
    await f.opened.db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    const write = saveWeightEntry(businessDb, { id: 'paused-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await entered.promise;
    f.controller.pause();
    release.resolve();
    await write;
    await advance(0);
    assert.equal(calls('/v1/sync/push'), 0);
    assert.equal(calls('/v1/sync/pull'), 0);
    assert.equal((await f.opened.db.getFirstAsync<{ id: string }>("SELECT id FROM weight_entries WHERE id='paused-weight'"))?.id, 'paused-weight');
    assert.equal((await f.opened.db.getFirstAsync<{ pending: number }>("SELECT COUNT(*) AS pending FROM sync_outbox WHERE state='pending'"))?.pending, 1);

    f.controller.start();
    await advance(0);
    assert.equal(calls('/v1/sync/push'), 1);
    assert.equal(calls('/v1/sync/pull'), 1);
    assert.equal((await f.opened.db.getFirstAsync<{ pending: number }>("SELECT COUNT(*) AS pending FROM sync_outbox WHERE state='pending'"))?.pending, 0);
  } finally {
    release.resolve();
    await f.close();
  }
});

test('可恢复 SQLite BUSY 自动重试，持续失败有界且后台和关闭后停止', async t => {
  const now = { value: 1000 };
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const transaction = db.transaction.bind(db);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  let failures = 0;
  db.transaction = async work => transaction(async tx => {
    const run = tx.runAsync.bind(tx);
    tx.runAsync = async (sql, args) => {
      if (sql.startsWith('UPDATE sync_state SET cursor=')) {
        failures += 1;
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return run(sql, args);
    };
    return work(tx);
  });
  try {
    await db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    assert.equal(pulls(), 1);
    const first = await getSyncState(db);
    assert.equal(first?.last_status, 'backoff');
    const delay = first!.retry_after - 1000;
    assert.ok(delay >= 1000 && delay < 2000);
    await advance(500);
    assert.equal(pulls(), 1, '持续本地错误不得忙轮询');
    await advance(delay - 500);
    assert.equal(pulls(), 2);
    const second = await getSyncState(db);
    assert.equal(second?.failures, 2);
    assert.ok(second!.retry_after - now.value >= 2000 && second!.retry_after - now.value < 3000);

    f.controller.pause();
    const paused = pulls();
    await advance(120_000);
    assert.equal(pulls(), paused, '后台不得继续本地错误重试');
    await f.controller.close();
    await advance(120_000);
    assert.equal(pulls(), paused, '关闭旧账号实例后不得继续请求');
    assert.ok(failures >= 2);
  } finally { await f.close(); }
});

test('最后待推送查询持续 BUSY 时退避递增有界，恢复后回到空闲节奏', async t => {
  const now = { value: 1000 };
  const pullTimes: number[] = [];
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') {
      pullTimes.push(now.value);
      return emptyPull(call);
    }
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const getFirst = db.getFirstAsync.bind(db);
  let failPending = true;
  db.getFirstAsync = async (sql, args) => {
    if (failPending && sql === "SELECT 1 FROM sync_outbox WHERE state='pending' LIMIT 1") {
      throw new Error('SQLITE_BUSY: database is locked');
    }
    return getFirst(sql, args);
  };
  try {
    await db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    assert.equal(pullTimes.length, 1);
    for (const base of [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]) {
      const state = await getSyncState(db);
      const delay = state!.retry_after - now.value;
      assert.equal(state?.last_status, 'backoff');
      assert.ok(delay >= base && delay < base + 1000, `failure backoff ${delay} should be ${base}..${base + 999}ms`);
      const before: number = pullTimes.length;
      await advance(delay - 1);
      assert.equal(pullTimes.length, before, '退避到期前不得重发完整 pull');
      await advance(1);
      assert.equal(pullTimes.length, before + 1);
    }

    failPending = false;
    const blocked = await getSyncState(db);
    await advance(blocked!.retry_after - now.value);
    assert.equal((await getSyncState(db))?.last_status, 'idle');
    const recovered = pullTimes.length;
    await advance(29_999);
    assert.equal(pullTimes.length, recovered, '故障解除后不得沿用错误重试节奏');
    await advance(1);
    assert.equal(pullTimes.length, recovered + 1, '成功一轮后恢复 30 秒空闲同步');

    f.controller.pause();
    const paused = pullTimes.length;
    await advance(600_000);
    assert.equal(pullTimes.length, paused, '切后台后不得再发请求');
    await f.controller.close();
    await advance(600_000);
    assert.equal(pullTimes.length, paused, '关闭旧账号实例后不得再发请求');
  } finally { await f.close(); }
});

test('一次 SQLite 写失败后无需手动唤醒即可恢复，永久本地错误不重排', async t => {
  const now = { value: 1000 };
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const transaction = db.transaction.bind(db);
  const original = db.runAsync.bind(db);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  let failOnce = true;
  let permanent = false;
  db.transaction = async work => transaction(async tx => {
    const run = tx.runAsync.bind(tx);
    tx.runAsync = async (sql, args) => {
      if (sql.startsWith('UPDATE sync_state SET cursor=') && (failOnce || permanent)) {
        const message = permanent ? 'SQLITE_CONSTRAINT: constraint failed' : 'SQLITE_BUSY: database is locked';
        failOnce = false;
        throw new Error(message);
      }
      return run(sql, args);
    };
    return work(tx);
  });
  try {
    await original("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    assert.equal(pulls(), 1);
    const failed = await getSyncState(db);
    assert.equal(failed?.last_status, 'backoff');
    const delay = failed!.retry_after - 1000;
    await advance(delay - 1);
    assert.equal(pulls(), 1);
    await advance(1);
    assert.equal(pulls(), 2, '后续自动 pull 应成功');
    assert.equal((await getSyncState(db))?.last_status, 'idle');

    permanent = true;
    await f.controller.runNow('manual');
    assert.equal(pulls(), 3);
    assert.equal((await getSyncState(db))?.last_status, 'error');
    const count = pulls();
    await advance(60_000);
    assert.equal(pulls(), count, '约束等永久本地错误不得自动重试');
  } finally { await f.close(); }
});

test('同步状态读取 BUSY 不忙轮询并按有界退避自动恢复', async t => {
  const now = { value: 1000 };
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const getFirst = db.getFirstAsync.bind(db);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  let failReads = true;
  let failures = 0;
  db.getFirstAsync = async (sql, args) => {
    if (failReads && sql.startsWith('SELECT') && sql.includes('FROM sync_state')) {
      failures += 1;
      throw new Error('SQLITE_BUSY: database is locked');
    }
    return getFirst(sql, args);
  };
  try {
    await db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    assert.equal(pulls(), 0);
    assert.equal(failures, 2, 'preflight 和失败处理各遇到一次 BUSY');
    await advance(500);
    assert.equal(failures, 2, '持续读取失败不得忙轮询');
    failReads = false;
    await advance(1500);
    assert.equal(pulls(), 1, '读取恢复后无需手动唤醒即可 pull');
    assert.equal((await getSyncState(db))?.last_status, 'idle');
  } finally { await f.close(); }
});

test('失败状态落库 BUSY 仍保留自动重试', async t => {
  const now = { value: 1000 };
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const transaction = db.transaction.bind(db);
  const run = db.runAsync.bind(db);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  let failCursor = true;
  let failStatus = true;
  db.transaction = async work => transaction(async tx => {
    const txRun = tx.runAsync.bind(tx);
    tx.runAsync = async (sql, args) => {
      if (failCursor && sql.startsWith('UPDATE sync_state SET cursor=')) {
        failCursor = false;
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return txRun(sql, args);
    };
    return work(tx);
  });
  try {
    await run("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    db.runAsync = async (sql, args) => {
      if (failStatus && sql.startsWith('UPDATE sync_state SET last_status=?,last_error=?,failures=?')) {
        failStatus = false;
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return run(sql, args);
    };
    await f.controller.runNow();
    assert.equal(pulls(), 1);
    await advance(999);
    assert.equal(pulls(), 1);
    await advance(1000);
    assert.equal(pulls(), 2, '状态写入恢复后应自动 pull');
    assert.equal((await getSyncState(db))?.last_status, 'idle');
  } finally { await f.close(); }
});

for (const trigger of ['local', 'foreground', 'manual'] as const) {
  test(`429 状态写入 BUSY 时 ${trigger} 不得绕过 300 秒 Retry-After`, async t => {
    const now = { value: 1000 };
    let firstPull = true;
    const f = await fixture(async call => {
      if (call.path === '/v1/sync/push') {
        const operations = call.body.operations as Record<string, unknown>[];
        return { generation: 1, results: operations.map(operation => ({ ...operation, status: 'accepted', revision: 1 })) };
      }
      if (call.path === '/v1/sync/pull') {
        if (firstPull) {
          firstPull = false;
          throw new AccountError(429, 'rate_limited', 300_000);
        }
        return emptyPull(call);
      }
      throw new Error(`unexpected ${call.path}`);
    }, { now, debounceMs: 0 });
    const tick = fakeSyncClock(t);
    const advance = async (ms: number) => { now.value += ms; await tick(ms); };
    const db = f.opened.db;
    const run = db.runAsync.bind(db);
    const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
    const pushes = () => f.calls.filter(call => call.path === '/v1/sync/push').length;
    let failStatus = true;
    db.runAsync = async (sql, args) => {
      if (failStatus && sql.startsWith('UPDATE sync_state SET last_status=?,last_error=?,failures=?')) {
        failStatus = false;
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return run(sql, args);
    };
    try {
      await run("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
      await f.controller.runNow();
      assert.equal(pulls(), 1);
      assert.equal((await getSyncState(db))?.retry_after, 0, 'BUSY 使持久化期限保持未写入');

      if (trigger === 'local') {
        await saveWeightEntry(db, { id: 'retry-after-weight', measuredAt: 100, weightKg: 68, now: 100 });
        f.controller.notifyLocalChange();
        await advance(0);
      } else if (trigger === 'foreground') {
        f.controller.pause();
        f.controller.start();
        await advance(0);
      } else {
        await f.controller.runNow('manual');
      }
      assert.equal(pulls(), 1);
      assert.equal(pushes(), 0);
      await advance(299_999);
      assert.equal(pulls(), 1, '到期前一毫秒不得重发');
      assert.equal(pushes(), 0);
      await advance(1);
      assert.equal(pulls(), 2, '到达原绝对期限后恢复');
      assert.equal(pushes(), trigger === 'local' ? 1 : 0);
      assert.equal((await getSyncState(db))?.last_status, 'idle');
      assert.equal((await getSyncState(db))?.retry_after, 0);
    } finally { await f.close(); }
  });
}

test('429 后的本地预检 BUSY 不改写服务端绝对期限', async t => {
  t.mock.method(Math, 'random', () => 0);
  const now = { value: 1000 };
  let firstPull = true;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') {
      if (firstPull) {
        firstPull = false;
        throw new AccountError(429, 'rate_limited', 300_000);
      }
      return emptyPull(call);
    }
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const run = db.runAsync.bind(db);
  const getFirst = db.getFirstAsync.bind(db);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  let failStatus = true;
  db.runAsync = async (sql, args) => {
    if (failStatus && sql.startsWith('UPDATE sync_state SET last_status=?,last_error=?,failures=?')) {
      failStatus = false;
      throw new Error('SQLITE_BUSY: database is locked');
    }
    return run(sql, args);
  };
  try {
    await run("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    assert.equal(pulls(), 1);
    assert.equal((await getSyncState(db))?.retry_after, 0);

    await advance(299_999);
    let failPreflight = true;
    db.getFirstAsync = async (sql, args) => {
      if (failPreflight && sql.startsWith('SELECT') && sql.includes('FROM sync_state')) {
        failPreflight = false;
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return getFirst(sql, args);
    };
    await f.controller.runNow('manual');
    assert.equal(now.value, 300_999);
    assert.equal(pulls(), 1, '到期前的手动同步及本地 BUSY 不得重发');
    assert.equal((await getSyncState(db))?.retry_after, 301_000, '本地 BUSY 保留原服务端期限');
    await advance(1);
    assert.equal(pulls(), 2, '数据库恢复后在原到期时间重试');
    assert.equal((await getSyncState(db))?.retry_after, 0);
  } finally { await f.close(); }
});

test('429 后连续两次状态读取 BUSY 仍守住原绝对期限', async t => {
  t.mock.method(Math, 'random', () => 0);
  const now = { value: 1000 };
  let firstPull = true;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') {
      if (firstPull) {
        firstPull = false;
        throw new AccountError(429, 'rate_limited', 300_000);
      }
      return emptyPull(call);
    }
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const run = db.runAsync.bind(db);
  const getFirst = db.getFirstAsync.bind(db);
  const pulls = () => f.calls.filter(call => call.path === '/v1/sync/pull').length;
  let failStatus = true;
  db.runAsync = async (sql, args) => {
    if (failStatus && sql.startsWith('UPDATE sync_state SET last_status=?,last_error=?,failures=?')) {
      failStatus = false;
      throw new Error('SQLITE_BUSY: database is locked');
    }
    return run(sql, args);
  };
  try {
    await run("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await f.controller.runNow();
    assert.equal(pulls(), 1);
    assert.equal((await getSyncState(db))?.retry_after, 0);

    await advance(299_999);
    let failReads = 2;
    db.getFirstAsync = async (sql, args) => {
      if (failReads > 0 && sql.startsWith('SELECT') && sql.includes('FROM sync_state')) {
        failReads -= 1;
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return getFirst(sql, args);
    };
    await f.controller.runNow('manual');
    assert.equal(failReads, 0, 'preflight 和失败处理读取各遇到一次 BUSY');
    assert.equal(pulls(), 1);
    await advance(1);
    assert.equal(pulls(), 2, '连续 BUSY 后在原服务端期限恢复请求');
    assert.equal((await getSyncState(db))?.retry_after, 0);
  } finally { await f.close(); }
});

test('reset 429 重开文件库后再次清除仍保留原 ID 和期限', async t => {
  const now = { value: 1000 };
  let firstReset = true;
  const resetOperations: unknown[] = [];
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/reset') {
      resetOperations.push(call.body.operation_id);
      if (firstReset) {
        firstReset = false;
        throw new AccountError(429, 'rate_limited', 300_000);
      }
      return { generation: 8 };
    }
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call, 8);
    if (call.path === '/v1/sync/pull') return emptyPull(call, 8);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  try {
    await f.controller.deleteAllCloudAndDeviceData();
    const operationId = (await getSyncState(f.opened.db))?.reset_operation_id;
    assert.equal(resetOperations.length, 1);
    assert.equal((await getSyncState(f.opened.db))?.retry_after, 301_000);

    await f.restart();
    await f.controller.deleteAllCloudAndDeviceData();
    assert.equal(resetOperations.length, 1, '重开后再次清除不得提前重发');
    assert.equal((await getSyncState(f.opened.db))?.reset_operation_id, operationId);
    assert.equal((await getSyncState(f.opened.db))?.retry_after, 301_000);

    await advance(299_999);
    assert.equal(resetOperations.length, 1);
    await advance(1);
    assert.deepEqual(resetOperations, [operationId, operationId]);
    assert.equal((await getSyncState(f.opened.db))?.reset_pending, 0);
    await advance(30_000);
    assert.equal(resetOperations.length, 2, '成功后不得再次重发 reset');
  } finally { await f.close(); }
});

for (const syncAt of [2000, 300_999]) {
  test(`reset 429 重开文件库后 ${syncAt} ms 首次同步真实 BUSY 保留原 ID 和绝对期限`, async t => {
    t.mock.method(Math, 'random', () => 0);
    const now = { value: 1000 };
    let firstReset = true;
    const resetOperations: unknown[] = [];
    const resetTimes: number[] = [];
    const f = await fixture(async call => {
      if (call.path === '/v1/sync/reset') {
        resetOperations.push(call.body.operation_id);
        resetTimes.push(now.value);
        if (firstReset) {
          firstReset = false;
          throw new AccountError(429, 'rate_limited', 300_000);
        }
        return { generation: 8 };
      }
      if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call, 8);
      if (call.path === '/v1/sync/pull') return emptyPull(call, 8);
      throw new Error(`unexpected ${call.path}`);
    }, { now });
    const tick = fakeSyncClock(t);
    const advance = async (ms: number) => { now.value += ms; await tick(ms); };
    let blocker: DatabaseSync | undefined;
    let lockHeld = false;
    try {
      await f.controller.deleteAllCloudAndDeviceData();
      const operationId = (await getSyncState(f.opened.db))?.reset_operation_id;
      assert.equal(resetOperations.length, 1);
      assert.equal((await getSyncState(f.opened.db))?.retry_after, 301_000);

      await f.restart();
      await advance(syncAt - 1000);
      assert.equal(now.value, syncAt);
      const db = f.opened.db;
      await db.execAsync('PRAGMA journal_mode=DELETE');
      blocker = new DatabaseSync(join(f.tmp.dir, 'data.sqlite'));
      blocker.exec('BEGIN EXCLUSIVE');
      lockHeld = true;
      const getFirst = db.getFirstAsync.bind(db);
      let busyFailures = 0;
      db.getFirstAsync = async (sql, args) => {
        try { return await getFirst(sql, args); }
        catch (error) {
          if (lockHeld && error instanceof Error && error.message.includes('database is locked')) {
            blocker!.exec('ROLLBACK');
            lockHeld = false;
            busyFailures += 1;
          }
          throw error;
        }
      };
      await f.controller.runNow('manual');
      db.getFirstAsync = getFirst;
      assert.equal(busyFailures, 1, 'preflight 必须遇到第二连接制造的真实 BUSY');
      const retainedOperationId = (await getSyncState(db))?.reset_operation_id;
      const retryAfter = (await getSyncState(db))?.retry_after;
      assert.equal(resetOperations.length, 1);

      if (syncAt === 2000) {
        await advance(2000);
        assert.equal(now.value, 4000);
        assert.equal(resetOperations.length, 1, '本地退避时间不得触发 reset');
      }
      await advance(300_999 - now.value);
      assert.equal(resetOperations.length, 1, '原 Retry-After 期限前不得重发');
      await advance(1);
      const atOriginalDeadline = [...resetOperations];
      if (syncAt + 2000 > 301_000) await advance(syncAt + 2000 - 301_000);
      assert.deepEqual(resetTimes, [1000, 301_000]);
      assert.deepEqual(atOriginalDeadline, [operationId, operationId]);
      assert.equal(retainedOperationId, operationId);
      assert.equal(retryAfter, 301_000);
      assert.equal((await getSyncState(db))?.reset_pending, 0);
      assert.equal((await getSyncState(db))?.reset_operation_id, null);
      await advance(30_000);
      assert.equal(resetOperations.length, 2, '成功后不得再次重发 reset');
    } finally {
      if (lockHeld) blocker?.exec('ROLLBACK');
      blocker?.close();
      await f.close();
    }
  });
}

test('reset 429 后遇本地 BUSY 仍复用原操作 ID 和绝对期限', async t => {
  t.mock.method(Math, 'random', () => 0);
  const now = { value: 1000 };
  let firstReset = true;
  const resetOperations: unknown[] = [];
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/reset') {
      resetOperations.push(call.body.operation_id);
      if (firstReset) {
        firstReset = false;
        throw new AccountError(429, 'rate_limited', 300_000);
      }
      return { generation: 8 };
    }
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call, 8);
    if (call.path === '/v1/sync/pull') return emptyPull(call, 8);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  const tick = fakeSyncClock(t);
  const advance = async (ms: number) => { now.value += ms; await tick(ms); };
  const db = f.opened.db;
  const run = db.runAsync.bind(db);
  const getFirst = db.getFirstAsync.bind(db);
  let failStatus = true;
  db.runAsync = async (sql, args) => {
    if (failStatus && sql.startsWith('UPDATE sync_state SET last_status=?,last_error=?,failures=?')) {
      failStatus = false;
      throw new Error('SQLITE_BUSY: database is locked');
    }
    return run(sql, args);
  };
  try {
    await f.controller.deleteAllCloudAndDeviceData();
    assert.equal(resetOperations.length, 1);
    const operationId = (await getSyncState(db))?.reset_operation_id;
    assert.equal(resetOperations[0], operationId);
    assert.equal((await getSyncState(db))?.retry_after, 0);

    await advance(299_999);
    let failPreflight = true;
    db.getFirstAsync = async (sql, args) => {
      if (failPreflight && sql.startsWith('SELECT') && sql.includes('FROM sync_state')) {
        failPreflight = false;
        throw new Error('SQLITE_BUSY: database is locked');
      }
      return getFirst(sql, args);
    };
    await f.controller.runNow('manual');
    assert.equal(resetOperations.length, 1);
    assert.equal((await getSyncState(db))?.retry_after, 301_000);
    await advance(1);
    assert.deepEqual(resetOperations, [operationId, operationId]);
    assert.equal((await getSyncState(db))?.reset_pending, 0);
  } finally { await f.close(); }
});

test('首次快照保留版本号相同的不同营养计划，同一 ID 的本机变更及餐食删除进入正常推送', async () => {
  const stored = planRecord('local-plan', null);
  const competing = planRecord('cloud-plan', null);
  const cloudAfterimage = { ...stored, revision: 2 };
  const staleMeal: SyncRecord = { entity_type: 'meal', entity_id: 'deleted-meal', deleted: false, revision: 1, payload: {} };
  let malformed = true;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return { enabled: true, photo_receipt: null };
    if (call.path === '/v1/sync/bootstrap') {
      return { ...emptyBootstrap(call), cursor: 4, records: [competing, cloudAfterimage, staleMeal,
        ...(malformed ? [{ ...weightRecord('bad-weight'), payload: {} }] : [])] };
    }
    if (call.path === '/v1/sync/push') {
      const ops = call.body.operations as { operation_id: string; entity_type: string; entity_id: string;
        base_revision: number; deleted: boolean; payload: { plan?: { kcal_target: number } } }[];
      assert.equal(ops.length, 2);
      const plan = ops.find(op => op.entity_type === 'nutrition_plan');
      assert.deepEqual([plan?.entity_id, plan?.base_revision, plan?.payload.plan?.kcal_target], ['local-plan', 1, 2150]);
      const meal = ops.find(op => op.entity_type === 'meal');
      assert.deepEqual([meal?.entity_id, meal?.deleted], ['deleted-meal', true]);
      return { generation: 1, results: ops.map(op => ({ ...op, status: 'accepted', revision: 3 })) };
    }
    assert.equal(call.path, '/v1/sync/pull');
    return emptyPull(call);
  }, { accountScopedConsent: true });
  try {
    const db = f.opened.db;
    await db.transaction(tx => withRemoteApplyGuard(tx, async () => { await applyRemoteRecord(tx, stored, 1); }));
    await db.runAsync('UPDATE nutrition_plans SET kcal_target=2150 WHERE id=?', ['local-plan']);
    await createMealWithPhotoAndJob(db, { clientOpId: 'deleted-op', mealId: 'deleted-meal', photoId: 'deleted-photo', jobId: 'deleted-job',
      relativePath: 'photos/deleted.jpg', sha256: 'a'.repeat(64), byteSize: 1, width: 1, height: 1, captureSource: 'camera',
      capturedAtUtc: 1, tzOffsetMin: 0, statisticsDate: '2026-01-01', promptVersion: 'test', now: 1 });
    await cancelMeal(db, 'deleted-meal', 2);
    await f.controller.runNow();
    assert.equal((await f.controller.getStatus()).phase, 'error');
    assert.equal((await getSyncState(db))?.cursor, 0);
    assert.equal(await db.getFirstAsync('SELECT 1 FROM nutrition_plans WHERE id=?', ['cloud-plan']), null);
    assert.equal((await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox'))?.n, 2);
    assert.equal(f.calls.filter(call => call.path === '/v1/sync/push').length, 0);
    malformed = false;
    await f.controller.runNow();
    assert.equal((await f.controller.getStatus()).phase, 'idle');
    assert.equal((await getSyncState(db))?.bootstrap_complete, 1);
    assert.deepEqual((await db.getAllAsync('SELECT id,version,kcal_target FROM nutrition_plans ORDER BY id')).map(row => ({ ...row as object })), [
      { id: 'cloud-plan', version: 1, kcal_target: 2000 }, { id: 'local-plan', version: 1, kcal_target: 2150 },
    ]);
    assert.equal(await db.getFirstAsync('SELECT 1 FROM meals WHERE deleted_at IS NULL'), null);
    assert.equal(await db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    await f.controller.runNow();
    assert.equal(f.calls.filter(call => call.path === '/v1/sync/bootstrap').length, 2);
    assert.equal(f.calls.filter(call => call.path === '/v1/sync/push').length, 1);
    assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check'), []);
  } finally { await f.close(); }
});

test('账号授权、撤回及重新授权以服务端回执为准，重启和换机保留原有记录', async () => {
  let enabled = false;
  const photoReceipt = '00000000-0000-4000-8000-000000000062';
  const newPhotoReceipt = '00000000-0000-4000-8000-000000000063';
  let activePhotoReceipt: string | null = null;
  let failure: AccountError | null = null;
  const lostReceipt = new AccountError(0, 'response_lost');
  let loseGrantResponse = true;
  let rejectRevoke = false;
  let loseRevokeResponse = false;
  let grantCount = 0;
  const respond: Responder = call => {
    if (call.path === '/v1/sync/consent') {
      if (failure) throw failure;
      if (call.method === 'GET') return { enabled, can_revoke: enabled, photo_receipt: activePhotoReceipt };
      if (call.method === 'DELETE' && rejectRevoke) throw lostReceipt;
      enabled = call.method === 'POST';
      if (enabled) assert.equal(call.body.privacy_version, 'health-privacy-2026-11-27.2');
      activePhotoReceipt = enabled ? (++grantCount === 1 ? photoReceipt : newPhotoReceipt) : null;
      if (enabled && loseGrantResponse) { loseGrantResponse = false; throw lostReceipt; }
      if (!enabled && loseRevokeResponse) throw lostReceipt;
      return enabled ? { status: 'accepted' } : { enabled: false };
    }
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  };
  const a = await fixture(respond, { accountScopedConsent: true });
  const b = await fixture(respond, { accountScopedConsent: true, deviceId: 'device-b' });
  try {
    assert.equal((await a.controller.getStatus()).consentChecked, false);
    failure = new AccountError(405, 'request_failed');
    await a.controller.runNow();
    assert.equal((await a.controller.getStatus()).consentChecked, false);
    assert.deepEqual(a.calls.map(call => call.method), ['GET']);
    await assert.rejects(a.controller.shouldOfferConsent(), failure);
    await assert.rejects(a.controller.grantConsent(), failure);
    assert.equal((await getSyncState(a.opened.db))?.privacy_version, null);

    failure = null;
    await a.opened.db.runAsync("INSERT INTO app_settings(key,value) VALUES('cloud_sync_consent_prompt_handled','1')");
    assert.equal(await a.controller.shouldOfferConsent(), true);
    a.controller.dismissConsentPrompt();
    assert.equal(await a.controller.shouldOfferConsent(), false);
    assert.ok(a.calls.every(call => call.method === 'GET'));
    assert.equal((await getSyncState(a.opened.db))?.privacy_version, null);

    enabled = true; // An older health-only receipt remains valid across devices.
    await b.controller.runNow();
    assert.equal(await b.controller.shouldOfferConsent(), false);
    assert.equal((await b.controller.getStatus()).phase, 'idle');
    assert.equal((await b.controller.getStatus()).photoConsentActive, false);
    assert.equal(await b.opened.db.getFirstAsync("SELECT 1 FROM app_settings WHERE key='meal_photo_account_consent'"), null);
    await assert.rejects(a.controller.grantConsent(), lostReceipt);
    assert.equal(enabled, true);
    assert.equal((await getSyncState(a.opened.db))?.privacy_version, null);
    await a.controller.grantConsent();
    assert.equal(a.calls.filter(call => call.method === 'POST').length, 1);
    assert.equal((await getSyncState(a.opened.db))?.privacy_version, HEALTH_SYNC_CONSENT_VERSION);
    await b.controller.runNow();
    assert.equal((await b.controller.getStatus()).phase, 'idle');
    assert.equal((await b.controller.getStatus()).photoConsentActive, true);
    assert.deepEqual(b.calls.filter(call => call.path === '/v1/sync/consent').map(call => call.method), ['GET', 'GET', 'GET']);
    const cachedReceipt = await b.opened.db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='meal_photo_account_consent'");
    assert.equal(cachedReceipt?.value, photoReceipt);

    await saveWeightEntry(a.opened.db, { id: 'keep-local', measuredAt: 100, weightKg: 68, now: 100 });
    rejectRevoke = true;
    await assert.rejects(a.controller.revokeConsent(), lostReceipt);
    assert.equal((await a.controller.getStatus()).photoConsentActive, true);
    rejectRevoke = false;
    loseRevokeResponse = true;
    await a.controller.revokeConsent();
    assert.equal((await a.controller.getStatus()).consentActive, false);
    assert.equal((await a.controller.getStatus()).photoConsentActive, false);
    assert.equal(await a.controller.shouldOfferConsent(), false);
    await a.restart();
    assert.equal(await a.controller.shouldOfferConsent(), true);
    const before = a.calls.length;
    await a.controller.runNow();
    assert.deepEqual(a.calls.slice(before).map(call => [call.path, call.method]), [['/v1/sync/consent', 'GET']]);
    assert.equal((await a.controller.getStatus()).phase, 'consent_required');
    const savedCursor = (await getSyncState(b.opened.db))?.cursor;
    await b.restart();
    await b.controller.runNow();
    assert.equal((await b.controller.getStatus()).phase, 'consent_required');
    assert.equal((await b.controller.getStatus()).photoConsentActive, false);
    assert.equal(await b.opened.db.getFirstAsync("SELECT 1 FROM app_settings WHERE key='meal_photo_account_consent'"), null);
    assert.ok(await a.opened.db.getFirstAsync("SELECT id FROM weight_entries WHERE id='keep-local'"));
    assert.ok(await a.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'));
    assert.equal((await getSyncState(b.opened.db))?.bootstrap_complete, 1);
    assert.equal((await getSyncState(b.opened.db))?.cursor, savedCursor);

    await a.controller.grantConsent();
    assert.equal(activePhotoReceipt, newPhotoReceipt);
    assert.equal((await a.controller.getStatus()).photoConsentActive, true);
    await b.restart();
    const resumedAt = b.calls.length;
    await b.controller.runNow();
    assert.equal((await b.controller.getStatus()).photoConsentActive, true);
    assert.deepEqual(b.calls.slice(resumedAt).map(call => [call.path, call.method]), [
      ['/v1/sync/consent', 'GET'], ['/v1/sync/pull', 'POST'],
    ]);
    const replacement = await fixture(respond, { accountScopedConsent: true, deviceId: 'device-c' });
    try {
      assert.equal(await replacement.controller.shouldOfferConsent(), false);
      await replacement.controller.runNow();
      assert.equal((await replacement.controller.getStatus()).photoConsentActive, true);
      assert.equal((await getSyncState(replacement.opened.db))?.bootstrap_complete, 1);
      assert.ok(replacement.calls.every(call => call.path !== '/v1/sync/consent' || call.method === 'GET'));
    } finally { await replacement.close(); }
    assert.ok([...a.calls, ...b.calls].every(call => call.path !== '/v1/sync/reset'));
  } finally { await Promise.all([a.close(), b.close()]); }
});

test('清除等待授权事务提交后持久化意图并完成代次更新', async () => {
  let enabled = false;
  let resets = 0;
  const receipt = '00000000-0000-4000-8000-000000000064';
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') {
      if (call.method === 'GET') return { enabled, can_revoke: enabled, photo_receipt: enabled ? receipt : null };
      enabled = true;
      return { status: 'accepted' };
    }
    if (call.path === '/v1/sync/reset') { resets += 1; return { generation: 2 }; }
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call, 2);
    if (call.path === '/v1/sync/pull') return emptyPull(call, 2);
    throw new Error(`unexpected ${call.path}`);
  }, { accountScopedConsent: true });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const db = f.opened.db;
  const transaction = db.transaction.bind(db);
  let pauseAuthorization = true;
  db.transaction = async work => transaction(async tx => {
    if (pauseAuthorization) {
      pauseAuthorization = false;
      const run = tx.runAsync.bind(tx);
      tx.runAsync = async (sql, args) => {
        if (sql.startsWith('UPDATE sync_state SET privacy_version')) {
          entered.resolve();
          await release.promise;
        }
        return run(sql, args);
      };
    }
    return work(tx);
  });
  let granting: Promise<void> | undefined;
  let clearing: Promise<void> | undefined;
  try {
    granting = f.controller.grantConsent();
    await entered.promise;
    clearing = f.controller.deleteAllCloudAndDeviceData();
    let clearSettled = false;
    void clearing.then(() => { clearSettled = true; }, () => { clearSettled = true; });
    await new Promise<void>(resolve => setImmediate(resolve));
    const settledBeforeRelease = clearSettled;
    assert.equal(resets, 0);
    release.resolve();
    await granting;
    await clearing;
    assert.equal(settledBeforeRelease, false, '清除不得在授权事务提交前结束');
    const state = await getSyncState(db);
    assert.equal(state?.privacy_version, HEALTH_SYNC_CONSENT_VERSION);
    assert.equal(state?.generation, 2);
    assert.equal(state?.reset_pending, 0);
    assert.equal(state?.reset_operation_id, null);
    assert.equal(resets, 1);
  } finally {
    release.resolve();
    await Promise.allSettled([granting, clearing]);
    await f.close();
  }
});

test('首次 snapshot 完整分页后才推进 cursor，网络中断从 offset 续传且不重复应用', async () => {
  const first = weightRecord('remote-1', 1, 71);
  const second = weightRecord('remote-2', 1, 72);
  const now = { value: 1000 };
  let failSecond = true;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') {
      if (!call.body.offset) return { snapshot_id: '00000000-0000-4000-8000-000000000002', generation: 4, cursor: 40, records: [first], next_offset: 1 };
      if (failSecond) { failSecond = false; throw new AccountError(0, 'offline'); }
      assert.equal(call.body.snapshot_id, '00000000-0000-4000-8000-000000000002');
      return { snapshot_id: '00000000-0000-4000-8000-000000000002', generation: 4, cursor: 40, records: [second], next_offset: null };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call, 4);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  try {
    await f.controller.runNow();
    let state = (await getSyncState(f.opened.db))!;
    assert.equal(state.bootstrap_offset, 1);
    assert.equal(state.bootstrap_complete, 0);
    assert.equal(state.cursor, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM weight_entries'))?.n, 1);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null, '远端应用不回声');
    now.value = 100000;
    await f.controller.runNow();
    state = (await getSyncState(f.opened.db))!;
    assert.equal(state.bootstrap_complete, 1);
    assert.equal(state.cursor, 40);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM weight_entries'))?.n, 2);
    assert.equal(f.calls.filter(call => call.path === '/v1/sync/push').length, 0);
  } finally { await f.close(); }
});

test('响应丢失后同一 operation 重试，重复 ack 幂等；base_revision 来自已确认版本', async () => {
  let pushes = 0;
  let cloud!: Record<string, unknown>;
  const now = { value: 1000 };
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      pushes++;
      const operation = (call.body.operations as Record<string, unknown>[])[0]!;
      assert.match(operation.operation_id as string, /^[0-9a-f-]{36}$/);
      assert.match(call.body.batch_id as string, /^[0-9a-f-]{36}$/);
      assert.equal(operation.base_revision, 0);
      cloud = { entity_type: operation.entity_type, entity_id: operation.entity_id, revision: 1, deleted: false, payload: operation.payload };
      if (pushes === 1) throw new AccountError(0, 'response_lost');
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'duplicate', entity_type: operation.entity_type,
        entity_id: operation.entity_id, revision: 1, record: cloud }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  }, { now });
  try {
    await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    assert.ok(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), '失败操作保留到下一次单飞循环');
    // The first cycle stops at the lost response. The retry acknowledges the already-applied operation.
    now.value = 100000;
    await f.controller.runNow();
    assert.equal(pushes, 2);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    assert.equal((await f.opened.db.getFirstAsync<{ revision: number }>('SELECT revision FROM sync_entity_versions'))?.revision, 1);
    assert.equal((await f.controller.getStatus()).conflictNotice, undefined);
  } finally { await f.close(); }
});

const BASE_PROFILE = { age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' } as const;
type ProfileOperation = {
  operation_id: string; entity_type: 'profile'; entity_id: string; base_revision: number; deleted: boolean;
  payload: { schema_version: number; profile: { id: string; revision: number; input_json: string; eligibility_status: string; updated_at: number };
    details: unknown; onboarding_seen: boolean };
};

async function exerciseMergedProfile(mode: 'accepted' | 'duplicate') {
  const baseRecord: SyncRecord = { entity_type: 'profile', entity_id: 'local', revision: 1, deleted: false, payload: {
    schema_version: 1, profile: { id: 'local', revision: 1, input_json: JSON.stringify(BASE_PROFILE), eligibility_status: 'eligible', updated_at: 1 },
    details: null, onboarding_seen: true,
  } };
  type Receipt = { revision: number; record: SyncRecord };
  const basePayload = baseRecord.payload as ProfileOperation['payload'];
  const receipts = new Map<string, Receipt>();
  const history = [{ ...baseRecord, cursor: 1 }];
  let cloud = baseRecord;
  let cursor = 1;
  let loseResponse = mode === 'duplicate';
  let firstAReceipt: Receipt | undefined;
  let replayedAReceipt: Receipt | undefined;
  let cursorAfterLoss: number | undefined;
  let historyLengthAfterLoss = 0;
  const operationIds: string[] = [];
  const responder: Responder = call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return {
      snapshot_id: '00000000-0000-4000-8000-000000000031', generation: 1, cursor: 1, records: [baseRecord], next_offset: null,
    };
    if (call.path === '/v1/sync/pull') return {
      generation: 1, changes: history.filter(record => record.cursor > Number(call.body.cursor)), next_cursor: cursor, has_more: false,
    };
    assert.equal(call.path, '/v1/sync/push');
    const operation = (call.body.operations as ProfileOperation[])[0]!;
    if (call.body.device_id === 'device-a') operationIds.push(operation.operation_id);
    const prior = receipts.get(operation.operation_id);
    if (prior) {
      if (call.body.device_id === 'device-a') {
        replayedAReceipt = prior;
        assert.equal(cursor, cursorAfterLoss, '重放不得推进模拟游标');
        assert.equal(history.length, historyLengthAfterLoss, '重放不得追加变更历史');
      }
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'duplicate',
        entity_type: 'profile', entity_id: 'local', revision: prior.revision, record: prior.record }] };
    }
    const submitted = operation.payload;
    const current = cloud.payload as ProfileOperation['payload'];
    cloud = { ...cloud, revision: cloud.revision + 1, payload: { ...current,
      ...(JSON.stringify(submitted.profile) !== JSON.stringify(basePayload.profile) ? { profile: submitted.profile } : {}),
      ...(submitted.onboarding_seen !== basePayload.onboarding_seen ? { onboarding_seen: submitted.onboarding_seen } : {}),
    } };
    cursor++;
    history.push({ ...cloud, cursor });
    const receipt = { revision: cloud.revision, record: cloud };
    receipts.set(operation.operation_id, receipt);
    if (call.body.device_id === 'device-a') {
      firstAReceipt = receipt;
      if (loseResponse) {
        loseResponse = false;
        cursorAfterLoss = cursor;
        historyLengthAfterLoss = history.length;
        throw new AccountError(0, 'response_lost');
      }
    }
    return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'accepted',
      entity_type: 'profile', entity_id: 'local', revision: receipt.revision, record: receipt.record }] };
  };
  const now = { value: 1000 };
  const a = await fixture(responder, { now });
  const b = await fixture(responder, { now, deviceId: 'device-b' });
  let aRefreshes = 0;
  let bRefreshes = 0;
  const observed: { age: number; heightCm: number; onboardingSeen: boolean }[] = [];
  const unsubscribeA = a.controller.subscribeToRemoteChanges(() => {
    aRefreshes++;
    void a.opened.db.getFirstAsync<{ input_json: string; onboarding_seen: string }>(`SELECT p.input_json,s.value AS onboarding_seen
      FROM health_profiles p,app_settings s WHERE p.id='local' AND s.key='health_onboarding_seen'`).then(row => {
      if (row) {
        const input = JSON.parse(row.input_json) as { age: number; heightCm: number };
        observed.push({ age: input.age, heightCm: input.heightCm, onboardingSeen: row.onboarding_seen === '1' });
      }
    });
  });
  const unsubscribeB = b.controller.subscribeToRemoteChanges(() => { bRefreshes++; });
  try {
    await a.controller.runNow();
    await b.controller.runNow();
    await new Promise(resolve => setImmediate(resolve));
    aRefreshes = 0;
    bRefreshes = 0;
    observed.length = 0;
    await b.opened.db.runAsync("UPDATE health_profiles SET revision=2,input_json=?,updated_at=2 WHERE id='local'",
      [JSON.stringify({ ...BASE_PROFILE, heightCm: 180 })]);
    await b.controller.runNow();
    assert.equal(bRefreshes, 0, '相同内容回执只推进版本，不刷新');

    await a.opened.db.runAsync("UPDATE app_settings SET value='0' WHERE key='health_onboarding_seen'");
    await a.opened.db.runAsync(`INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
      VALUES('profile:local','profile','local',0,2,2)`);
    await a.controller.runNow();
    if (mode === 'duplicate') {
      assert.equal(aRefreshes, 0, '响应丢失尚未应用合并记录');
      now.value += 100_000;
      await a.controller.runNow();
    }
    await new Promise(resolve => setImmediate(resolve));
    const stored = await a.opened.db.getFirstAsync<{ input_json: string; onboarding_seen: string }>(`SELECT p.input_json,s.value AS onboarding_seen
      FROM health_profiles p,app_settings s WHERE p.id='local' AND s.key='health_onboarding_seen'`);
    assert.deepEqual(JSON.parse(stored!.input_json), { ...BASE_PROFILE, heightCm: 180 });
    assert.equal(stored!.onboarding_seen, '0');
    assert.equal(aRefreshes, 1);
    assert.deepEqual(observed.at(-1), { age: 30, heightCm: 180, onboardingSeen: false });
    assert.equal(operationIds.length, mode === 'duplicate' ? 2 : 1);
    assert.ok(operationIds.every(id => id === operationIds[0]), '重试必须复用同一 operationId');
    if (mode === 'duplicate') {
      assert.equal(replayedAReceipt, firstAReceipt, '重放必须返回首次接受的原记录和原修订');
      assert.equal(cursor, cursorAfterLoss);
      assert.equal(history.length, historyLengthAfterLoss);
    }
    await a.controller.runNow();
    assert.equal(aRefreshes, 1, '同修订 pull 回显不重复刷新');
    assert.equal((await a.controller.getStatus()).conflictNotice, undefined);
    assert.equal((await b.controller.getStatus()).conflictNotice, undefined, '普通下拉不产生提示');
  } finally { unsubscribeA(); unsubscribeB(); await Promise.all([a.close(), b.close()]); }
}

for (const mode of ['accepted', 'duplicate'] as const) {
  test(`S-03 双设备不同字段合并 ${mode}：提交后通知一次且同修订回显不重复`, async () => {
    await exerciseMergedProfile(mode);
  });
}

test('S-03 仅确认版本或返回相同编码记录时不刷新', async () => {
  let pushes = 0;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      pushes++;
      const operation = (call.body.operations as Record<string, unknown>[])[0]!;
      assert.equal(operation.base_revision, pushes - 1);
      const result = { operation_id: operation.operation_id, status: 'accepted', entity_type: 'weight_entry',
        entity_id: 'local-weight', revision: pushes };
      return { generation: 1, results: [pushes === 1 ? result : { ...result, record: {
        entity_type: 'weight_entry', entity_id: 'local-weight', revision: pushes, deleted: false, payload: operation.payload,
      } }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  });
  let refreshes = 0;
  const unsubscribe = f.controller.subscribeToRemoteChanges(() => { refreshes++; });
  try {
    await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    assert.equal(refreshes, 0, '仅确认版本不刷新');
    await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 69, now: 200 });
    await f.controller.runNow();
    assert.equal(pushes, 2);
    assert.equal((await f.opened.db.getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM weight_entries'))?.weight_kg, 69);
    assert.equal(refreshes, 0, '相同编码记录不刷新');
  } finally { unsubscribe(); await f.close(); }
});

for (const status of ['accepted', 'conflict'] as const) test(`${status} 回执事务回滚时不刷新、不留下业务写入或未读提示`, async () => {
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      const operations = call.body.operations as { operation_id: string; entity_type: SyncRecord['entity_type']; entity_id: string;
        payload: { weight: Record<string, unknown> } }[];
      return { generation: 1, results: operations.map((operation, index) => index === 1 ? {
        operation_id: operation.operation_id, status: 'accepted', entity_type: operation.entity_type, entity_id: 'mismatched-entity', revision: 1,
      } : {
        operation_id: operation.operation_id, status, entity_type: operation.entity_type, entity_id: operation.entity_id, revision: 1,
        record: { entity_type: operation.entity_type, entity_id: operation.entity_id, revision: 1, deleted: false,
          payload: { ...operation.payload, weight: { ...operation.payload.weight, weight_kg: 99 } } },
      }) };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  });
  let refreshes = 0;
  const unsubscribe = f.controller.subscribeToRemoteChanges(() => { refreshes++; });
  try {
    await saveWeightEntry(f.opened.db, { id: 'rollback-a', measuredAt: 100, weightKg: 68, now: 100 });
    await saveWeightEntry(f.opened.db, { id: 'rollback-b', measuredAt: 100, weightKg: 69, now: 100 });
    await f.controller.runNow();
    assert.equal(refreshes, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM weight_entries WHERE weight_kg=99'))?.n, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM sync_outbox WHERE state='pending'"))?.n, 2);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 0);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_conflicts'), null);
    assert.equal((await f.controller.getStatus()).conflictNotice, undefined);
  } finally { unsubscribe(); await f.close(); }
});

for (const mode of ['confirmed', 'lost', 'legacy'] as const) test(`逐条离线删除传播到第二台设备（${mode}），旧编辑不能恢复餐食`, async () => {
  const mealId = 'meal-to-delete';
  const now = { value: 1_000 };
  const online = { value: true };
  const updates: (SyncRecord & { cursor: number })[] = [];
  let conflictedDeleteId: string | undefined;
  let replayedConflict = false;
  const responder: Responder = call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/pull') return { generation: 1,
      changes: updates.filter(record => record.cursor > Number(call.body.cursor)), next_cursor: updates.length, has_more: false };
    assert.equal(call.path, '/v1/sync/push');
    const operations = call.body.operations as (Pick<SyncRecord, 'entity_type' | 'entity_id' | 'deleted' | 'payload'> & { operation_id: string; base_revision: number })[];
    assert.equal(operations.length, 1);
    const operation = operations[0]!;
    const prior = updates.at(-1);
    if (operation.deleted && mode === 'legacy' && operation.base_revision === 0) {
      if (!conflictedDeleteId) {
        conflictedDeleteId = operation.operation_id;
        throw new AccountError(0, 'lost_conflict_response');
      }
      assert.equal(operation.operation_id, conflictedDeleteId);
      replayedConflict = true;
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'duplicate',
        entity_type: 'meal', entity_id: mealId, revision: 1, record: prior }] };
    }
    if (operation.deleted) {
      assert.equal(operation.base_revision, mode === 'lost' ? 0 : 1);
      if (mode === 'legacy') assert.notEqual(operation.operation_id, conflictedDeleteId);
    }
    const conflict = !!prior?.deleted && !operation.deleted;
    const record: SyncRecord = conflict ? prior! : { entity_type: 'meal', entity_id: mealId, revision: updates.length + 1,
      deleted: operation.deleted, payload: operation.deleted ? {} : operation.payload };
    if (!conflict) updates.push({ ...record, cursor: updates.length + 1 });
    if (mode !== 'confirmed' && updates.length === 1) throw new AccountError(0, 'response_lost');
    return { generation: 1, results: [{ operation_id: operation.operation_id, status: conflict ? 'conflict' : 'accepted',
      entity_type: record.entity_type, entity_id: record.entity_id, revision: record.revision, record }] };
  };
  const a = await fixture(responder, { now, online });
  const b = await fixture(responder, { now, deviceId: 'device-b' });
  const activeMeal = (db: typeof a.opened.db) => db.getFirstAsync('SELECT 1 FROM meals WHERE id=? AND deleted_at IS NULL', [mealId]);
  let aRefreshes = 0;
  let bRefreshes = 0;
  const unsubscribeA = a.controller.subscribeToRemoteChanges(() => { aRefreshes++; });
  const unsubscribeB = b.controller.subscribeToRemoteChanges(() => { bRefreshes++; });
  try {
    await createMealWithPhotoAndJob(a.opened.db, { clientOpId: 'client-meal', mealId, photoId: 'photo-1', jobId: 'job-1', relativePath: 'photos/synthetic.jpg',
      sha256: 'a'.repeat(64), byteSize: 1, width: 1, height: 1, captureSource: 'camera', capturedAtUtc: 1, tzOffsetMin: 0,
      statisticsDate: '2026-01-01', promptVersion: 'test', now: 1 });
    await a.controller.runNow();
    await b.controller.runNow();
    assert.ok(await activeMeal(b.opened.db));
    assert.equal(bRefreshes, 1);

    online.value = false;
    await cancelMeal(a.opened.db, mealId, 2);
    await a.controller.runNow();
    assert.equal(await activeMeal(a.opened.db), null);
    assert.ok(await activeMeal(b.opened.db));
    assert.ok(await a.opened.db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_id=? AND state='pending' AND payload_json IS NULL", [mealId]));
    assert.equal((await a.controller.getStatus()).phase, 'offline');

    if (mode !== 'confirmed') await setMealType(b.opened.db, mealId, '午餐', 3);
    online.value = true;
    now.value += 100_000;
    await a.controller.runNow();
    if (mode === 'legacy') {
      assert.ok(conflictedDeleteId);
      assert.equal(await activeMeal(a.opened.db), null);
      assert.ok(await a.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'));
      now.value += 100_000;
      await a.controller.runNow();
      assert.equal(replayedConflict, true);
    }
    await b.controller.runNow();
    assert.equal(updates.length, 2);
    assert.equal(updates.at(-1)?.deleted, true);
    for (const { opened } of [a, b]) {
      assert.equal(await activeMeal(opened.db), null);
      assert.equal(await opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    }
    assert.equal(aRefreshes, 0, '本机删除回执不重复刷新');
    assert.equal(bRefreshes, 2, '另一台设备只在创建和删除落库后各刷新一次');
    await b.controller.runNow();
    assert.equal(bRefreshes, 2);
  } finally { unsubscribeA(); unsubscribeB(); await Promise.all([a.close(), b.close()]); }
});

test('conflict 归档 loser、应用当前 record 并结束操作，不死循环', async () => {
  let pushes = 0;
  const current = weightRecord('local-weight', 3, 80);
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return { snapshot_id: '00000000-0000-4000-8000-000000000003', generation: 1, cursor: 3, records: [current], next_offset: null };
    if (call.path === '/v1/sync/push') {
      pushes++;
      const operation = (call.body.operations as Record<string, unknown>[])[0]!;
      assert.equal(operation.base_revision, 0, 'pending 不得把未应用的远端版本当作 merge base');
      assert.equal((await getSyncState(f.opened.db))?.cursor, 3);
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'conflict', entity_type: 'weight_entry',
        entity_id: 'local-weight', revision: 3, record: current }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  });
  let refreshes = 0;
  const unsubscribe = f.controller.subscribeToRemoteChanges(() => { refreshes++; });
  try {
    await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    assert.equal(pushes, 1);
    assert.equal(refreshes, 1, '冲突落库后刷新一次');
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    assert.equal((await f.opened.db.getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM weight_entries'))?.weight_kg, 80);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_conflicts WHERE resolved_at IS NOT NULL'))?.n, 1);
    assert.equal((await f.controller.getStatus()).conflictNotice?.count, 1);
  } finally { unsubscribe(); await f.close(); }
});

for (const { outcome, replacementKcal = 2200, needsConfirmation = false, inactive = false, unread } of [
  { outcome: '目标 2200 → 1850 kcal', replacementKcal: 1850, unread: 1 },
  { outcome: '切换生效计划，目标和确认状态相同', unread: 0 },
  { outcome: '覆盖始终未生效的旧计划，首页展示不变', inactive: true, unread: 0 },
  { outcome: '切换生效计划，四项目标相同但首页需要确认', needsConfirmation: true, unread: 1 },
]) test(`营养计划冲突：首页 ${outcome}`, async () => {
  const overridden = planRecord('local-plan', null, 1);
  const competing = planRecord('competing-plan', null, inactive ? 3 : 2);
  const localVersion = inactive ? 2 : 3;
  Object.assign(overridden.payload!.plan as object, { kcal_target: 2200, profile_revision: 2 });
  Object.assign(competing.payload!.plan as object, { kcal_target: replacementKcal, profile_revision: needsConfirmation ? 1 : 2,
    method_version: 'other-method' });
  const env = await makeEnv();
  const { db, now } = env.deps;
  const responder: Responder = call => {
    if (call.path === '/v1/sync/consent') return { enabled: true, photo_receipt: null };
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    assert.equal(call.path, '/v1/sync/push');
    const operations = call.body.operations as { operation_id: string; entity_type: string; entity_id: string; base_revision: number;
      payload: { schema_version: number; plan: Record<string, unknown> } }[];
    assert.equal(operations.length, 1);
    const [operation] = operations;
    assert.deepEqual([operation?.entity_type, operation?.entity_id, operation?.base_revision, operation?.payload.plan.version],
      ['nutrition_plan', 'local-plan', 1, localVersion]);
    const record = { ...overridden, revision: 2, payload: { ...operation!.payload,
      plan: { ...operation!.payload.plan, version: 1, ...(inactive ? { kcal_target: 2400 } : {}) } } };
    return { generation: 1, results: [{ operation_id: operation!.operation_id, entity_type: record.entity_type,
      entity_id: record.entity_id, status: 'conflict', revision: record.revision, record }] };
  };
  const controller = new CloudSyncController({ ...identity, db, now, newId: randomUUID, ownerCurrent: () => true,
    accountScopedConsent: true, deferAutomaticStart: true,
    authorized: async (path, body, method = 'POST') => responder({ path, body: body as Call['body'], method }) });
  const home = async () => {
    const { value: { plan, dashboard }, retry } = await loadLocalSnapshot(env.deps, false, undefined, false, false);
    assert.equal(retry, false);
    assert.ok(plan.status === 'fulfilled' && dashboard.status === 'fulfilled');
    const { profile, current } = plan.value;
    const { target } = dashboard.value;
    assert.ok(profile && current && target);
    const { kcal, protein, fat, carbs } = target;
    return { planId: current.id, methodVersion: target.methodVersion, nutrients: { kcal, protein, fat, carbs },
      needsConfirmation: needsNutritionPlanConfirmation(profile.revision, current.profile_revision) };
  };
  try {
    await initializeSyncState(db, identity, now());
    await db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
      await tx.runAsync(`INSERT INTO health_profiles(id,revision,input_json,eligibility_status,updated_at)
        VALUES('local',2,?,'eligible',100)`, [JSON.stringify(BASE_PROFILE)]);
      await applyRemoteRecord(tx, overridden, now());
      await applyRemoteRecord(tx, competing, now());
    }));
    await db.runAsync("UPDATE nutrition_plans SET version=? WHERE id='local-plan'", [localVersion]);
    const nutrients = { kcal: 2200, protein: 120, fat: 60, carbs: 240 };
    assert.deepEqual(await home(), { planId: inactive ? 'competing-plan' : 'local-plan',
      methodVersion: inactive ? 'other-method' : 'test', nutrients, needsConfirmation: false });
    assert.equal((await controller.getStatus()).conflictNotice, undefined);

    await controller.runNow();

    assert.deepEqual(await home(), { planId: 'competing-plan', methodVersion: 'other-method',
      nutrients: { ...nutrients, kcal: replacementKcal }, needsConfirmation });
    const stored = await db.getFirstAsync<{ version: number; kcal_target: number }>("SELECT version,kcal_target FROM nutrition_plans WHERE id='local-plan'");
    assert.equal(stored?.version, 1);
    assert.equal(stored?.kcal_target, inactive ? 2400 : 2200);
    assert.equal(await db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    assert.ok(await db.getFirstAsync("SELECT 1 FROM sync_conflicts WHERE entity_id='local-plan' AND resolved_at IS NOT NULL"));
    assert.equal((await controller.getStatus()).conflictNotice?.count ?? 0, unread, `${outcome}后的未读冲突数`);
  } finally { await controller.close(); env.cleanup(); }
});

function weightConflict(call: Call, revision: number, weight: number, generation = 1) {
  const operations = call.body.operations as { operation_id: string; entity_id: string; entity_type: string }[];
  return { generation, results: operations.map(operation => ({ ...operation, status: 'conflict', revision,
    record: weightRecord(operation.entity_id, revision, weight) })) };
}

test('冲突未读重启可见，确认排队时新冲突提交，只将已展示的记录标为已读', { timeout: 5000 }, async () => {
  let revision = 1;
  const f = await fixture(call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    assert.equal(call.path, '/v1/sync/push');
    return weightConflict(call, revision++, 80);
  });
  const inserted = Promise.withResolvers<void>();
  const commit = Promise.withResolvers<void>();
  try {
    await f.opened.db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    await f.restart();
    const shown = (await f.controller.getStatus()).conflictNotice!;
    assert.equal(shown.count, 1);

    const db = f.opened.db;
    const transaction = db.transaction.bind(db);
    db.transaction = async work => transaction(async tx => {
      const run = tx.runAsync.bind(tx);
      tx.runAsync = async (sql, args) => {
        const result = await run(sql, args);
        if (sql.startsWith('INSERT INTO sync_conflicts')) { inserted.resolve(); await commit.promise; }
        return result;
      };
      return work(tx);
    });
    await saveWeightEntry(db, { id: 'local-weight', measuredAt: 100, weightKg: 69, now: 200 });
    const syncing = f.controller.runNow();
    await inserted.promise;
    const reading = f.controller.markConflictsRead(shown);
    commit.resolve();
    await Promise.all([syncing, reading]);
    db.transaction = transaction;

    const current = (await f.controller.getStatus()).conflictNotice!;
    assert.equal(current.count, 1);
    assert.ok(current.throughId > shown.throughId);
    assert.equal((await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_conflicts WHERE resolved_at IS NOT NULL AND notice_read_at IS NULL'))?.n, 1);
    const before = await db.getAllAsync('SELECT * FROM weight_entries');
    const requests = f.calls.length;
    await f.controller.markConflictsRead(current);
    await f.controller.markConflictsRead(current);
    assert.equal(f.calls.length, requests);
    assert.deepEqual(await db.getAllAsync('SELECT * FROM weight_entries'), before);
    assert.equal(await db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    await f.restart();
    assert.equal((await f.controller.getStatus()).conflictNotice, undefined);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_conflicts WHERE resolved_at IS NOT NULL AND notice_read_at IS NOT NULL'))?.n, 2);
  } finally { commit.resolve(); await f.close(); }
});

test('冲突回执仅改变元数据、版本已应用或保住更新的本地编辑时没有未读', async () => {
  let pushes = 0;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    assert.equal(call.path, '/v1/sync/push');
    pushes++;
    if (pushes === 1) return weightConflict(call, 1, 68);
    if (pushes === 2) return weightConflict(call, 1, 90);
    if (pushes === 3) {
      await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 72, now: 400 });
      return weightConflict(call, 2, 90);
    }
    const operations = call.body.operations as Record<string, unknown>[];
    return { generation: 1, results: operations.map(operation => ({ ...operation, status: 'accepted', revision: 3 })) };
  });
  try {
    const db = f.opened.db;
    await db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    for (const [now, weightKg] of [[110, 68], [200, 69], [300, 70]] as const) {
      await saveWeightEntry(db, { id: 'local-weight', measuredAt: 100, weightKg, now });
      await f.controller.runNow();
      assert.equal((await f.controller.getStatus()).conflictNotice, undefined);
    }
    assert.equal(pushes, 4);
    assert.equal((await db.getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM weight_entries'))?.weight_kg, 72);
    assert.equal((await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_conflicts WHERE resolved_at IS NOT NULL AND notice_generation IS NULL'))?.n, 3);
  } finally { await f.close(); }
});

test('餐食冲突保留本机任务和照片时不提示，实际改变餐别时提示', async () => {
  let pushes = 0;
  const f = await fixture(call => {
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    assert.equal(call.path, '/v1/sync/push');
    const [operation] = call.body.operations as { operation_id: string; entity_type: 'meal'; entity_id: string;
      payload: { meal: Record<string, unknown>; photos: Record<string, unknown>[] } }[];
    assert.ok(operation);
    const revision = ++pushes;
    return { generation: 1, results: [{ ...operation, status: 'conflict', revision,
      record: { entity_type: 'meal', entity_id: operation.entity_id, revision, deleted: false, payload: {
        ...operation.payload, meal: { ...operation.payload.meal, revision: 10 + revision, status: 'processing',
          ...(revision === 2 ? { meal_type: '晚餐' } : {}) },
        photos: operation.payload.photos.map(photo => ({ ...photo, status: 'missing', sha256: 'b'.repeat(64) })),
      } } }] };
  });
  try {
    const db = f.opened.db;
    await db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
    await createMealWithPhotoAndJob(db, { clientOpId: 'client-meal', mealId: 'meal-1', photoId: 'photo-1', jobId: 'job-1',
      relativePath: 'photos/synthetic.jpg', sha256: 'a'.repeat(64), byteSize: 1, width: 1, height: 1, captureSource: 'camera',
      capturedAtUtc: 1, tzOffsetMin: 0, statisticsDate: '2026-01-01', promptVersion: 'test', now: 1 });
    await f.controller.runNow();
    const meal = await db.getFirstAsync<{ status: string; revision: number }>('SELECT status,revision FROM meals');
    assert.equal(meal?.status, 'queued');
    assert.equal(meal?.revision, 11);
    const photo = await db.getFirstAsync<{ status: string; sha256: string }>('SELECT status,sha256 FROM meal_photos');
    assert.equal(photo?.status, 'local_saved');
    assert.equal(photo?.sha256, 'a'.repeat(64));
    assert.equal((await f.controller.getStatus()).conflictNotice, undefined);

    await setMealType(db, 'meal-1', '午餐', 2);
    await f.controller.runNow();
    assert.equal((await db.getFirstAsync<{ meal_type: string }>('SELECT meal_type FROM meals'))?.meal_type, '晚餐');
    assert.equal((await f.controller.getStatus()).conflictNotice?.count, 1);
    assert.equal(pushes, 2);
  } finally { await f.close(); }
});

test('冲突确认按账号和数据集隔离，换代次后旧确认失效', async () => {
  const responder: Responder = call => call.path === '/v1/sync/pull' ? emptyPull(call, Number(call.body.generation))
    : weightConflict(call, 1, 80, Number(call.body.generation));
  const a = await fixture(responder);
  const b = await fixture(responder, { ownerUserId: 'owner-b' });
  const otherDataset = await fixture(responder, { datasetId: 'dataset-new' });
  try {
    for (const { opened, controller } of [a, b, otherDataset]) {
      await opened.db.runAsync("UPDATE sync_state SET generation=1,bootstrap_complete=1,last_status='idle' WHERE id=1");
      await saveWeightEntry(opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
      await controller.runNow();
    }
    const shown = (await a.controller.getStatus()).conflictNotice!;
    await a.controller.markConflictsRead(shown);
    for (const { controller } of [b, otherDataset]) {
      await controller.markConflictsRead(shown);
      const ownNotice = (await controller.getStatus()).conflictNotice!;
      assert.equal(ownNotice.count, 1);
      assert.equal(ownNotice.throughId, shown.throughId, '独立 SQLite 的行号可相同');
    }
    const stale = (await b.controller.getStatus()).conflictNotice!;
    await b.opened.db.runAsync('UPDATE sync_state SET generation=2 WHERE id=1');
    assert.equal((await b.controller.getStatus()).conflictNotice, undefined);
    await b.controller.markConflictsRead(stale);
    assert.equal(await b.opened.db.getFirstAsync('SELECT 1 FROM sync_conflicts WHERE notice_read_at IS NOT NULL'), null);
    await saveWeightEntry(b.opened.db, { id: 'new-generation', measuredAt: 100, weightKg: 68, now: 100 });
    await b.controller.runNow();
    const newNotice = (await b.controller.getStatus()).conflictNotice!;
    assert.equal(newNotice.generation, 2);
    assert.equal(newNotice.count, 1);
  } finally { await Promise.all([a.close(), b.close(), otherDataset.close()]); }
});

test('已有 v21 库升级后保留业务数据及历史冲突，历史日志保持已读状态之外', async () => {
  const tmp = makeTempDir('sync-notice-v21-');
  const path = join(tmp.dir, 'data.sqlite');
  try {
    const raw = new DatabaseSync(path);
    try {
      raw.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL)');
      for (const migration of MIGRATIONS.filter(m => m.version <= 21)) {
        raw.exec(migration.sql);
        raw.prepare('INSERT INTO schema_migrations VALUES(?,1)').run(migration.version);
      }
      raw.exec(`INSERT INTO sync_state(id,owner_user_id,dataset_id,device_id,generation,applying_remote,updated_at)
        VALUES(1,'owner-a','dataset-a','device-a',1,1,21);
        INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at) VALUES('kept',1,70,'manual',1,1);
        UPDATE sync_state SET applying_remote=0 WHERE id=1;
        INSERT INTO sync_conflicts(operation_id,entity_type,entity_id,reason,created_at,resolved_at)
        VALUES('old-resolved','weight_entry','kept','conflict',10,11),('old-unresolved','weight_entry','kept','conflict',20,NULL);`);
    } finally { raw.close(); }
    const opened = await openNodeDb(path);
    const controller = new CloudSyncController({ ...identity, db: opened.db, ownerCurrent: () => true,
      newId: () => 'unused', authorized: async () => { throw new Error('unexpected request'); } });
    try {
      assert.equal(await migrate(opened.db), MIGRATIONS.length);
      assert.equal((await controller.getStatus()).conflictNotice, undefined);
      assert.equal((await opened.db.getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM weight_entries'))?.weight_kg, 70);
      const prior = await opened.db.getAllAsync<{ resolved_at: number | null }>('SELECT resolved_at FROM sync_conflicts ORDER BY id');
      assert.deepEqual(prior.map(row => row.resolved_at), [11, null]);
    } finally { await controller.close(); opened.close(); }
  } finally { tmp.cleanup(); }
});

test('ack 期间的本地新写换 operation UUID，不被旧 record 覆盖，下一批使用已确认的线性 base', async () => {
  let pushes = 0;
  const operationIds: string[] = [];
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      pushes++;
      const operations = call.body.operations as Record<string, unknown>[];
      const operation = operations[0]!;
      operationIds.push(operation.operation_id as string);
      if (pushes === 1) {
        assert.equal(operation.base_revision, 0);
        await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 200, weightKg: 75, now: 200 });
      } else assert.equal(operation.base_revision, 1);
      const payload = operation.payload as { weight: Record<string, unknown> };
      const record = weightRecord('local-weight', pushes, payload.weight.weight_kg as number);
      record.payload = { weight: Object.fromEntries(Object.entries(payload.weight).sort(([a], [b]) => a.localeCompare(b))), schema_version: 1 };
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'accepted', entity_type: 'weight_entry',
        entity_id: 'local-weight', revision: pushes, record }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  });
  let refreshes = 0;
  const unsubscribe = f.controller.subscribeToRemoteChanges(() => { refreshes++; });
  try {
    await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    assert.equal(pushes, 2);
    assert.equal(refreshes, 0, '旧回执未改变可见内容，不刷新');
    assert.notEqual(operationIds[0], operationIds[1]);
    assert.match(operationIds[1]!, /^[0-9a-f-]{36}$/);
    assert.equal((await f.opened.db.getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM weight_entries'))?.weight_kg, 75);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
  } finally { unsubscribe(); await f.close(); }
});

test('429 使用 Retry-After；永久错误隔离操作但保留本地 payload', async () => {
  const now = { value: 1000 };
  let mode: 'limited' | 'permanent' = 'limited';
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') throw new AccountError(mode === 'limited' ? 429 : 422, 'rejected', mode === 'limited' ? 5000 : undefined);
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  }, { now });
  try {
    await saveWeightEntry(f.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    assert.equal((await getSyncState(f.opened.db))?.retry_after, 6000);
    assert.equal((await f.opened.db.getFirstAsync<{ state: string }>('SELECT state FROM sync_outbox'))?.state, 'pending');
    now.value = 6000; mode = 'permanent';
    await f.controller.runNow();
    assert.equal((await f.opened.db.getFirstAsync<{ state: string }>('SELECT state FROM sync_outbox'))?.state, 'isolated');
    assert.ok(await f.opened.db.getFirstAsync('SELECT payload_json FROM sync_outbox WHERE payload_json IS NOT NULL'));
    assert.ok(await f.opened.db.getFirstAsync('SELECT 1 FROM weight_entries'));
  } finally { await f.close(); }
});

test('批量校验失败逐条定位，正常记录仍确认，坏聚合单独隔离', async () => {
  let pushes = 0;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      pushes++;
      const operations = call.body.operations as Record<string, unknown>[];
      if (operations.some(operation => 'large' in (operation.payload as Record<string, unknown>))) throw new AccountError(422, 'payload_too_large');
      const operation = operations[0]!;
      const record = weightRecord('good-weight', 1, 68);
      record.payload = operation.payload as Record<string, unknown>;
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'accepted', entity_type: 'weight_entry', entity_id: 'good-weight', revision: 1, record }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  });
  try {
    await saveWeightEntry(f.opened.db, { id: 'good-weight', measuredAt: 100, weightKg: 68, now: 100 });
    await saveWeightEntry(f.opened.db, { id: 'bad-weight', measuredAt: 100, weightKg: 69, now: 100 });
    await serializeDirtyOutbox(f.opened.db, 101);
    await f.opened.db.runAsync("UPDATE sync_outbox SET payload_json=? WHERE entity_id='bad-weight'", [JSON.stringify({ schema_version: 1, large: 'x'.repeat(70 * 1024) })]);
    await f.controller.runNow();
    assert.equal(pushes, 3);
    assert.equal(await f.opened.db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_id='good-weight'"), null);
    assert.equal((await f.opened.db.getFirstAsync<{ state: string }>("SELECT state FROM sync_outbox WHERE entity_id='bad-weight'"))?.state, 'isolated');
    assert.equal((await f.opened.db.getFirstAsync<{ revision: number }>("SELECT revision FROM sync_entity_versions WHERE entity_id='good-weight'"))?.revision, 1);
    await f.opened.db.runAsync("UPDATE sync_state SET last_status='idle',last_error=NULL WHERE id=1");
    const status = await f.controller.getStatus();
    assert.equal(status.phase, 'error');
    assert.equal(status.pending, 1, '隔离记录存在时不能显示已全部同步');
  } finally { await f.close(); }
});

test('云 reset 离线保留 intent，联网重试；generation_changed 清旧 outbox 且不复活旧数据', async () => {
  const online = { value: false };
  let resets = 0;
  let pushCalls = 0;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/reset') { resets++; return { generation: 8 }; }
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call, resets ? 8 : 1);
    if (call.path === '/v1/sync/push') { pushCalls++; throw new AccountError(409, 'generation_changed'); }
    if (call.path === '/v1/sync/pull') return emptyPull(call, resets ? 8 : 1);
    throw new Error('unexpected');
  }, { online });
  try {
    await saveWeightEntry(f.opened.db, { id: 'old-local', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.deleteAllCloudAndDeviceData();
    assert.equal(resets, 0);
    assert.equal((await getSyncState(f.opened.db))?.reset_pending, 2);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM weight_entries'), null);
    const operation = (await getSyncState(f.opened.db))?.reset_operation_id;
    online.value = true;
    await f.controller.runNow();
    assert.equal(resets, 1);
    assert.equal((await getSyncState(f.opened.db))?.reset_pending, 0);
    assert.equal((await getSyncState(f.opened.db))?.reset_operation_id, null);
    assert.ok(operation);

    await saveWeightEntry(f.opened.db, { id: 'must-not-revive', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    assert.equal(pushCalls, 1);
    assert.equal(await f.opened.db.getFirstAsync("SELECT 1 FROM weight_entries WHERE id='must-not-revive'"), null);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
  } finally { await f.close(); }
});

test('reset 待联网期间的新记录不被重试二次清除，并在新代际上传', async () => {
  const online = { value: false };
  let resets = 0;
  let pushes = 0;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/reset') { resets++; return { generation: 2 }; }
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call, 2);
    if (call.path === '/v1/sync/push') {
      pushes++;
      const operation = (call.body.operations as Record<string, unknown>[])[0]!;
      const record = weightRecord('after-reset', 1, 72);
      record.payload = operation.payload as Record<string, unknown>;
      return { generation: 2, results: [{ operation_id: operation.operation_id, status: 'accepted', entity_type: 'weight_entry', entity_id: 'after-reset', revision: 1, record }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call, 2);
    throw new Error(`unexpected ${call.path}`);
  }, { online });
  try {
    await saveWeightEntry(f.opened.db, { id: 'before-reset', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.deleteAllCloudAndDeviceData();
    await saveWeightEntry(f.opened.db, { id: 'after-reset', measuredAt: 200, weightKg: 72, now: 200 });
    assert.equal((await getSyncState(f.opened.db))?.reset_pending, 2);
    online.value = true;
    await f.controller.runNow();
    assert.equal(resets, 1);
    assert.equal(pushes, 1);
    assert.ok(await f.opened.db.getFirstAsync("SELECT 1 FROM weight_entries WHERE id='after-reset'"));
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
  } finally { await f.close(); }
});

test('双账号切换关闭旧同步，迟到 push 响应不写旧库也不污染新账号', async () => {
  let release!: () => void;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const pushStarted = new Promise<void>(resolve => { started = resolve; });
  let currentOwner = 'owner-a';
  const a = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      started(); await waiting;
      const operation = (call.body.operations as Record<string, unknown>[])[0]!;
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'accepted', entity_type: 'weight_entry',
        entity_id: 'local-weight', revision: 1 }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  }, { ownerCurrent: () => currentOwner === 'owner-a' });
  const b = await fixture(async () => { throw new Error('账号 B 不应继承 A 的请求'); });
  try {
    await saveWeightEntry(a.opened.db, { id: 'local-weight', measuredAt: 100, weightKg: 68, now: 100 });
    const running = a.controller.runNow(); await pushStarted;
    currentOwner = 'owner-b';
    const closing = a.controller.close(); release(); await running; await closing;
    assert.ok(await a.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'));
    assert.equal(await b.opened.db.getFirstAsync('SELECT 1 FROM weight_entries'), null);
    assert.equal(b.calls.length, 0);
  } finally { await a.close(); await b.close(); }
});

test('隐私协议升级要求重新授权，未授权前不发送同步请求', async () => {
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  });
  try {
    await f.opened.db.runAsync("UPDATE sync_state SET privacy_version='old',last_status='idle' WHERE id=1");
    assert.equal((await f.controller.getStatus()).phase, 'consent_required');
    await f.controller.runNow();
    assert.equal(f.calls.length, 0);
    await f.controller.grantConsent();
    await f.controller.runNow();
    const consent = f.calls.find(call => call.path === '/v1/sync/consent');
    assert.equal(consent?.body.privacy_version, HEALTH_SYNC_CONSENT_VERSION);
    assert.equal((await getSyncState(f.opened.db))?.consented_at, 1000);
  } finally { await f.close(); }
});

test('pull 期间新增的本地写在当前 flight 结束后自动补跑', async () => {
  let pulls = 0;
  let pushes = 0;
  let pushed!: () => void;
  const pushSeen = new Promise<void>(resolve => { pushed = resolve; });
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      pushes++;
      const operation = (call.body.operations as Record<string, unknown>[])[0]!;
      const record = weightRecord('late-weight', 1, 73);
      record.payload = operation.payload as Record<string, unknown>;
      pushed();
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'accepted', entity_type: 'weight_entry', entity_id: 'late-weight', revision: 1, record }] };
    }
    if (call.path === '/v1/sync/pull') {
      pulls++;
      if (pulls === 1) {
        await saveWeightEntry(f.opened.db, { id: 'late-weight', measuredAt: 100, weightKg: 73, now: 100 });
        f.controller.notifyLocalChange();
      }
      return emptyPull(call);
    }
    throw new Error(`unexpected ${call.path}`);
  }, { debounceMs: 0 });
  try {
    await f.controller.runNow();
    await Promise.race([pushSeen, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('缺少自动补跑')), 1000))]);
    await f.controller.runNow();
    assert.equal(pushes, 1);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
  } finally { await f.close(); }
});

test('HTTP 仅允许固定同步 POST；远端恢复与同步不会调用 AI fetch', async () => {
  const urls: string[] = [];
  const http = createAccountHttp('https://example.com', async url => {
    urls.push(String(url));
    return new Response(JSON.stringify({ snapshot_id: 's', generation: 1, cursor: 0, records: [], next_offset: null }), { status: 200 });
  });
  await http.request('/v1/sync/bootstrap', { device_id: 'd', limit: 50 }, 'token', 'POST');
  await assert.rejects(http.request('/v1/sync/not-allowed', {}, 'token', 'POST'), /路径无效/);
  assert.deepEqual(urls, ['https://example.com/v1/sync/bootstrap']);
  let aiFetches = 0;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      const operation = (call.body.operations as Record<string, unknown>[])[0]!;
      return { generation: 1, results: [{ operation_id: operation.operation_id, status: 'accepted', entity_type: 'meal', entity_id: 'meal-1', revision: 1 }] };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  });
  try {
    const input: NewMealInput = { clientOpId: 'c', mealId: 'meal-1', photoId: 'p', jobId: 'j', relativePath: 'photos/private.jpg',
      sha256: 'a'.repeat(64), byteSize: 1, width: 1, height: 1, captureSource: 'camera', capturedAtUtc: 1, tzOffsetMin: 0,
      statisticsDate: '2026-01-01', promptVersion: 'test', now: 1 };
    await createMealWithPhotoAndJob(f.opened.db, input);
    await setMealType(f.opened.db, 'meal-1', '早餐', 2);
    const aiFetch = async () => { aiFetches++; throw new Error('禁止 AI'); };
    void aiFetch;
    await f.controller.runNow();
    assert.equal(aiFetches, 0);
    const body = JSON.stringify(f.calls.find(call => call.path === '/v1/sync/push')?.body);
    assert.ok(!body.includes('photos/private.jpg'));
    assert.ok(!body.includes('base64'));
  } finally { await f.close(); }
});

test('bootstrap 子计划跨页先到且第二次请求中断时，不提交 offset，重取后完整恢复且重复记录幂等', async () => {
  const root = planRecord('plan-root', null);
  const child = planRecord('plan-child', root.entity_id, 2);
  const now = { value: 1000 };
  let failSecond = true;
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') {
      if (!call.body.offset) return { snapshot_id: '00000000-0000-4000-8000-000000000002', generation: 4, cursor: 40, records: [child], next_offset: 1 };
      assert.equal((await getSyncState(f.opened.db))?.bootstrap_offset, 0);
      assert.equal((await getSyncState(f.opened.db))?.cursor, 0);
      if (failSecond) { failSecond = false; throw new AccountError(0, 'offline'); }
      return { snapshot_id: '00000000-0000-4000-8000-000000000002', generation: 4, cursor: 40, records: [root, child], next_offset: null };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call, 4);
    throw new Error(`unexpected ${call.path}`);
  }, { now });
  try {
    await f.controller.runNow();
    let state = (await getSyncState(f.opened.db))!;
    assert.equal(state.bootstrap_offset, 0);
    assert.equal(state.bootstrap_complete, 0);
    assert.equal(state.cursor, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans'))?.n, 0);
    now.value = 100000;
    await f.controller.runNow();
    state = (await getSyncState(f.opened.db))!;
    assert.equal(state.bootstrap_complete, 1);
    assert.equal(state.cursor, 40);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans'))?.n, 2);
    assert.equal((await f.opened.db.getFirstAsync<{ previous_plan_id: string }>('SELECT previous_plan_id FROM nutrition_plans WHERE id=?', [child.entity_id]))?.previous_plan_id, root.entity_id);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 2);
  } finally { await f.close(); }
});

test('增量 pull 父计划在后续页时才提交缓冲记录和 cursor', async () => {
  const root = planRecord('plan-root', null);
  const child = planRecord('plan-child', root.entity_id, 2);
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/pull') {
      if (call.body.cursor === 0) return { generation: 1, changes: [{ ...child, cursor: 1 }], next_cursor: 1, has_more: true };
      assert.equal(call.body.cursor, 1);
      assert.equal((await getSyncState(f.opened.db))?.cursor, 0);
      return { generation: 1, changes: [{ ...root, cursor: 2 }, { ...child, cursor: 3 }], next_cursor: 3, has_more: false };
    }
    throw new Error(`unexpected ${call.path}`);
  });
  try {
    await f.controller.runNow();
    assert.equal((await getSyncState(f.opened.db))?.cursor, 3);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans'))?.n, 2);
    assert.equal((await f.opened.db.getFirstAsync<{ previous_plan_id: string }>('SELECT previous_plan_id FROM nutrition_plans WHERE id=?', [child.entity_id]))?.previous_plan_id, root.entity_id);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 2);
  } finally { await f.close(); }
});

test('bootstrap 最终仍缺父记录时，不推进 offset、cursor 或实体版本', async () => {
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return { snapshot_id: '00000000-0000-4000-8000-000000000002', generation: 4, cursor: 40,
      records: [planRecord('orphan', 'missing-parent')], next_offset: null };
    if (call.path === '/v1/sync/pull') return emptyPull(call, 4);
    throw new Error(`unexpected ${call.path}`);
  });
  try {
    await f.controller.runNow();
    const state = (await getSyncState(f.opened.db))!;
    assert.equal(state.bootstrap_offset, 0);
    assert.equal(state.bootstrap_complete, 0);
    assert.equal(state.cursor, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans'))?.n, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 0);
  } finally { await f.close(); }
});

test('增量 pull 最终仍缺父记录时，不推进 cursor 或实体版本', async () => {
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/pull') return { generation: 1,
      changes: [{ ...planRecord('orphan', 'missing-parent'), cursor: 1 }], next_cursor: 1, has_more: false };
    throw new Error(`unexpected ${call.path}`);
  });
  try {
    await f.controller.runNow();
    assert.equal((await getSyncState(f.opened.db))?.cursor, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM nutrition_plans'))?.n, 0);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 0);
  } finally { await f.close(); }
});

test('loadBatch 集合取版本和 attempts，ack 每批仅预取一次 outbox', async () => {
  const statements: string[] = [];
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') {
      const operations = call.body.operations as Record<string, unknown>[];
      return { generation: 1, results: operations.map(operation => ({
        operation_id: operation.operation_id, status: 'accepted', entity_type: operation.entity_type,
        entity_id: operation.entity_id, revision: 1,
      })) };
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error(`unexpected ${call.path}`);
  }, { sql: statements });
  try {
    await saveWeightEntry(f.opened.db, { id: 'weight-a', measuredAt: 100, weightKg: 68, now: 100 });
    await saveWeightEntry(f.opened.db, { id: 'weight-b', measuredAt: 101, weightKg: 69, now: 101 });
    await f.controller.runNow();
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    assert.equal((await f.opened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM sync_entity_versions'))?.n, 2);
    assert.equal(statements.filter(sql => sql.includes('LEFT JOIN sync_entity_versions')).length, 2, '非空批及结束空批各 JOIN 一次');
    const attempts = statements.filter(sql => sql.includes('UPDATE sync_outbox SET attempts=attempts+1'));
    assert.equal(attempts.length, 1);
    assert.ok(attempts[0]!.includes('IN (?,?)'));
    assert.equal(statements.filter(sql => sql.includes('SELECT * FROM sync_outbox WHERE (entity_type=? AND entity_id=?) OR (entity_type=? AND entity_id=?)')).length, 1);
    assert.equal(statements.some(sql => sql.includes('SELECT * FROM sync_outbox WHERE operation_id=?')), false);
    assert.equal(statements.some(sql => sql.includes('SELECT revision FROM sync_entity_versions WHERE entity_type=? AND entity_id=?')), false);
  } finally { await f.close(); }
});

test('代次清理首轮失败时保留本地清理围栏，重试前不会推送旧记录', async () => {
  const now = { value: 1000 };
  let cleanupAttempts = 0;
  let pushes = 0;
  const cleanup: CloudSyncCleanup = async () => {
    if (++cleanupAttempts === 1) throw new Error('synthetic scan failure');
    await clearSyncBusinessData(f.opened.db, now.value, true);
  };
  const f = await fixture(call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call, cleanupAttempts ? 2 : 1);
    if (call.path === '/v1/sync/push') {
      pushes++;
      throw new AccountError(409, 'generation_changed');
    }
    if (call.path === '/v1/sync/pull') return emptyPull(call, 2);
    throw new Error('unexpected');
  }, { now, cleanup });
  try {
    await saveWeightEntry(f.opened.db, { id: 'prior-generation', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    const blocked = await getSyncState(f.opened.db);
    assert.equal(blocked?.generation, 1);
    assert.equal(blocked?.last_error, 'generation_cleanup_pending');
    await f.controller.runNow();
    assert.equal(cleanupAttempts, 1);
    assert.equal(pushes, 1);
    now.value = blocked!.retry_after;
    await f.controller.runNow();
    await f.controller.runNow();
    assert.equal(cleanupAttempts, 2);
    assert.equal(pushes, 1);
    assert.equal((await getSyncState(f.opened.db))?.generation, 2);
    assert.equal(await f.opened.db.getFirstAsync('SELECT 1 FROM weight_entries'), null);
  } finally { await f.close(); }
});

test('同代快照过期后从第一页重开并保留本地变更', async () => {
  const now = { value: 1000 };
  let read = 0;
  const f = await fixture(call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') {
      read++;
      if (read === 1) return { ...emptyBootstrap(call), records: [weightRecord('cloud')], next_offset: 1 };
      if (read === 2) throw new AccountError(404, 'snapshot_expired');
      assert.equal(call.body.generation, 1);
      assert.equal(call.body.snapshot_id, undefined);
      return { ...emptyBootstrap(call), snapshot_id: 'fresh', records: [weightRecord('cloud', 2, 71)] };
    }
    if (call.path === '/v1/sync/push') throw new AccountError(429, 'limited');
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  }, { now });
  try {
    await saveWeightEntry(f.opened.db, { id: 'offline', measuredAt: 100, weightKg: 68, now: 100 });
    await f.controller.runNow();
    await f.controller.runNow();
    assert.equal(read, 3);
    assert.deepEqual((await f.opened.db.getAllAsync<{ id: string; weight_kg: number }>('SELECT id,weight_kg FROM weight_entries ORDER BY id')).map(row => ({ ...row })),
      [{ id: 'cloud', weight_kg: 71 }, { id: 'offline', weight_kg: 68 }]);
    assert.ok(await f.opened.db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE entity_id='offline'"));
  } finally { await f.close(); }
});

test('isolateOperations 按 updated_at CAS 隔离坏操作，不受 payload_json 格式差异卡死', async () => {
  const now = { value: 1000 };
  const f = await fixture(call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') return emptyBootstrap(call);
    if (call.path === '/v1/sync/push') throw new AccountError(422, 'invalid_payload');
    if (call.path === '/v1/sync/pull') return emptyPull(call);
    throw new Error('unexpected');
  }, { now });
  try {
    // 故意写入带额外空白与不同键序的 payload_json（JSON.stringify(JSON.parse(x)) !== x）
    await f.opened.db.runAsync(
      `INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,schema_version,payload_json,state,attempts,created_at,updated_at)
       VALUES('00000000-0000-4000-8000-000000000099','weight_entry','bad-format',0,1,?,'pending',0,500,500)`,
      ['{ "b": 1, "2": 2, "a": 3 }'],
    );
    await f.controller.runNow();
    const row = await f.opened.db.getFirstAsync<{ state: string; last_error: string | null }>(
      "SELECT state,last_error FROM sync_outbox WHERE entity_id='bad-format'",
    );
    assert.equal(row?.state, 'isolated');
    assert.equal(row?.last_error, 'invalid_payload');
  } finally { await f.close(); }
});

test('首次上传前清单已发布，bootstrap 期间新增、编辑和删除都推送一次', { timeout: 5000 }, async () => {
  const requestedBootstrap = Promise.withResolvers<void>();
  const receiveBootstrap = Promise.withResolvers<void>();
  type WeightOperation = {
    entity_type: 'weight_entry'; entity_id: string; deleted: boolean; operation_id: string;
    payload: { weight?: { weight_kg: number } } | null;
  };
  const sent: WeightOperation[] = [];
  const f = await fixture(async call => {
    if (call.path === '/v1/sync/consent') return {};
    if (call.path === '/v1/sync/bootstrap') {
      requestedBootstrap.resolve();
      await receiveBootstrap.promise;
      return { ...emptyBootstrap(call), records: [weightRecord('weight-000'), weightRecord('weight-001')] };
    }
    if (call.path === '/v1/sync/push') {
      const operations = call.body.operations as WeightOperation[];
      sent.push(...operations);
      return { generation: 1, results: operations.map(operation => ({ ...operation, revision: 2, status: 'accepted' })) };
    }
    assert.equal(call.path, '/v1/sync/pull');
    return emptyPull(call);
  });
  let running: Promise<void> | undefined;
  try {
    const { db } = f.opened;
    await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
      await tx.runAsync(`WITH RECURSIVE seq(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM seq WHERE n<100)
        INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at)
        SELECT printf('weight-%03d',n),1,70,'manual',1,1 FROM seq`);
    }));
    running = f.controller.runNow();
    await Promise.race([requestedBootstrap.promise, running]);
    assert.equal((await getSyncState(db))?.has_bootstrap_manifest, 1);
    const readIds = () => db.getAllAsync<{ entity_id: string; operation_id: string; payload_json: string | null }>(
      'SELECT entity_id,operation_id,payload_json FROM sync_outbox ORDER BY entity_id');
    const frozen = await readIds();
    assert.equal(frozen.length, 101);
    assert.ok(frozen.every(row => row.payload_json));
    await saveWeightEntry(db, { id: 'weight-new', measuredAt: 2, weightKg: 68, now: 2 });
    await saveWeightEntry(db, { id: 'weight-000', measuredAt: 2, weightKg: 69, now: 2 });
    await db.runAsync("DELETE FROM weight_entries WHERE id='weight-001'");
    const idsAfterEdits = await readIds();
    assert.notEqual(idsAfterEdits[0]?.operation_id, frozen[0]?.operation_id);
    assert.notEqual(idsAfterEdits[1]?.operation_id, frozen[1]?.operation_id);
    receiveBootstrap.resolve();
    await running;
    assert.equal((await f.controller.getStatus()).phase, 'idle');
    assert.equal((await getSyncState(db))?.bootstrap_complete, 1);
    assert.deepEqual(await readIds(), []);
    assert.equal(sent.length, 102);
    assert.equal(new Set(sent.map(operation => operation.operation_id)).size, 102);
    const byEntity = new Map(sent.map(operation => [operation.entity_id, operation]));
    assert.equal(byEntity.size, 102);
    assert.equal(byEntity.get('weight-new')?.payload?.weight?.weight_kg, 68);
    assert.equal(byEntity.get('weight-000')?.payload?.weight?.weight_kg, 69);
    assert.equal(byEntity.get('weight-001')?.deleted, true);
    assert.equal(byEntity.get('weight-002')?.operation_id, frozen[2]?.operation_id);
    assert.equal(await db.getFirstAsync("SELECT 1 FROM weight_entries WHERE id='weight-001'"), null);
    await f.controller.runNow();
    assert.equal(sent.length, 102);
    assert.equal(f.calls.filter(call => call.path === '/v1/sync/bootstrap').length, 1);
  } finally {
    receiveBootstrap.resolve();
    await running;
    await f.close();
  }
});

test('首次清单分批期间触发代次清理，不发布旧清单或发送 bootstrap', { timeout: 5000 }, async () => {
  const checkpointCommitted = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const f = await fixture(call => {
    assert.equal(call.path, '/v1/sync/consent');
    return {};
  });
  let running: Promise<void> | undefined;
  try {
    const { db } = f.opened;
    const transact = db.transaction;
    let paused = false;
    db.transaction = async task => {
      await transact(task);
      if (!paused) {
        paused = true;
        checkpointCommitted.resolve();
        await resume.promise;
      }
    };
    await saveWeightEntry(db, { id: 'old-weight', measuredAt: 1, weightKg: 70, now: 1 });
    running = f.controller.runNow();
    await Promise.race([checkpointCommitted.promise, running]);
    assert.equal(await db.getFirstAsync("SELECT 1 FROM sync_state WHERE bootstrap_seed_table=1 AND bootstrap_manifest_json IS NULL") !== null, true);
    await clearSyncBusinessData(db, 2, true);
    resume.resolve();
    await running;
    assert.deepEqual(f.calls.map(call => call.path), ['/v1/sync/consent']);
    const state = await getSyncState(db);
    assert.equal(state?.has_bootstrap_manifest, 0);
    assert.equal(state?.reset_pending, 3);
    assert.equal(await db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);
    assert.ok(await db.getFirstAsync('SELECT 1 FROM sync_state WHERE bootstrap_seed_table=0 AND bootstrap_seed_after IS NULL'));
  } finally {
    resume.resolve();
    await running;
    await f.close();
  }
});
