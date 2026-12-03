import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { CURRENT_AGREEMENTS } from '../src/application/accounts/agreements.ts';
import { AccountSession, AUTH_STORAGE_KEY } from '../src/application/accounts/session.ts';
import { SyntheticAccountBackend } from '../src/application/accounts/mock.ts';
import { AccountError, createAccountHttp, type AccountTransport } from '../src/application/accounts/api.ts';
import { DatasetRegistry, DatasetLease } from '../src/application/accounts/datasets.ts';
import { accountGate } from '../src/config/accountFlags.ts';
import { memorySecretStorage, openNodeDb, makeTempDir, nodeFileOps } from './helpers/nodeAdapters.ts';
const password = 'Synthetic-Password-1234';
function fixture() {
  const storage = memorySecretStorage();
  const api: AccountTransport = new SyntheticAccountBackend(storage, randomUUID, async s => createHash('sha256').update(s).digest('hex'));
  const session = new AccountSession(api, storage);
  const register = (email: string) => session.register(email, password);
  return { storage, api, session, register };
}
test('account flags default closed; release cannot enable; HTTP/URL secrets rejected', () => {
  assert.equal(accountGate(false, 'true'), false);
  assert.equal(accountGate(true, undefined), false);
  assert.equal(accountGate(true, 'true'), true);
  assert.throws(() => createAccountHttp('http://127.0.0.1:8000'));
  assert.throws(() => createAccountHttp('https://a:b@example.com'));
  assert.throws(() => createAccountHttp('https://example.com?token=secret'));
});
test('register/auto-login/me; opaque tokens; SecureStore keeps no access and preserves unrelated entries', async () => {
  const f = fixture();
  await f.storage.setItemAsync('unrelated-test-setting', 'synthetic-unchanged');
  const user = await f.register('a@example.com');
  assert.equal((await f.session.me()).id, user.id);
  assert.equal(user.email_verified, false);
  await assert.rejects(f.api.request('/v1/auth/register', { email: 'A@example.com', password }), e => e instanceof AccountError && e.status === 409);
  const saved = JSON.parse((await f.storage.getItemAsync(AUTH_STORAGE_KEY))!);
  assert.equal(saved.phase, 'ready'); assert.ok(saved.refresh); assert.equal(saved.access, undefined);
  assert.equal(await f.storage.getItemAsync('unrelated-test-setting'), 'synthetic-unchanged');
  await f.session.logout();
  assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
});
test('multiple concurrent expired calls refresh exactly once and restore across process state', async () => {
  const f = fixture(); await f.register('a@example.com');
  let calls = 0;
  const transport: AccountTransport = { request: async (...args) => { if (args[0] === '/v1/auth/refresh') calls++; return f.api.request(...args); } };
  const restored = new AccountSession(transport, f.storage);
  await restored.restore(); assert.equal(calls, 1);
  await Promise.all(Array.from({ length: 12 }, () => restored.refresh()));
  assert.equal(calls, 2);
});
test('response loss drops refresh; next restore does not replay old token', async () => {
  const f = fixture(); await f.register('a@example.com');
  let refreshes = 0;
  const transport: AccountTransport = { request: async (...args) => {
    const result = await f.api.request(...args);
    if (args[0] === '/v1/auth/refresh') { refreshes++; throw new AccountError(0, 'lost_response'); }
    return result;
  } };
  const restored = new AccountSession(transport, f.storage);
  await restored.restore(); assert.equal(restored.state.phase, 'offline');
  assert.ok(restored.state.user);
  const again = new AccountSession(transport, f.storage); await again.restore();
  assert.equal(refreshes, 1); assert.equal(again.state.phase, 'offline');
});
test('cold start with a known disconnected network retains refresh until a connected restart', async () => {
  const f = fixture();
  const user = await f.register('a@example.com');
  const saved = await f.storage.getItemAsync(AUTH_STORAGE_KEY);
  let disconnected = true;
  let refreshes = 0;
  const transport: AccountTransport = { async request(...args) {
    if (args[0] === '/v1/auth/refresh') {
      refreshes++;
      if (disconnected) throw new AccountError(0, 'network');
    }
    return f.api.request(...args);
  } };
  const start = () => new AccountSession(transport, f.storage, Date.now, async () => disconnected);
  const offline = start();
  await offline.restore();
  assert.equal(offline.state.phase, 'offline');
  assert.equal(offline.state.user?.id, user.id);
  assert.equal(refreshes, 0);
  assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), saved);

  disconnected = false;
  const online = start();
  await online.restore();
  assert.equal(online.state.phase, 'ready');
  assert.equal(online.state.user?.id, user.id);
  assert.equal(refreshes, 1);
});
test('cold start restores the local owner while a slow profile check still fences remote work', async () => {
  const f = fixture();
  const user = await f.register('local-first@example.com');
  const verification = Promise.withResolvers<void>();
  const checking = Promise.withResolvers<void>();
  const sent: string[] = [];
  const session = new AccountSession({ async request(...args) {
    sent.push(args[0]);
    if (args[0] === '/v1/me') {
      checking.resolve();
      await verification.promise;
    }
    if (args[0] === '/v1/sync/pull') return { verified: true };
    return f.api.request(...args);
  } }, f.storage);
  let localRestored = false;
  const local = session.restore({ localFirst: true }).then(() => { localRestored = true; });
  let remote: Promise<unknown> | undefined;
  try {
    await checking.promise;
    assert.equal(localRestored, true);
    assert.deepEqual(session.state, { user, phase: 'offline' });
    remote = session.authorized('/v1/sync/pull');
    await Promise.resolve();
    assert.deepEqual(sent, ['/v1/auth/refresh', '/v1/me']);
  } finally {
    verification.resolve();
    await local;
    await remote;
  }
  assert.deepEqual(await remote, { verified: true });
  assert.deepEqual(session.state, { user, phase: 'ready' });
});
test('offline cold start revalidates on reconnect and rejects a mismatched identity before remote work', async () => {
  const f = fixture();
  const user = await f.register('reconnect@example.com');
  let disconnected = true;
  const sent: string[] = [];
  const session = new AccountSession({ async request(...args) {
    sent.push(args[0]);
    if (args[0] === '/v1/me') return { ...user, id: 'other-owner' };
    return f.api.request(...args);
  } }, f.storage, Date.now, async () => disconnected);
  await session.restore();
  assert.deepEqual(session.state, { user, phase: 'offline' });
  assert.deepEqual(sent, []);

  disconnected = false;
  const verification = session.resumeRestoredSession();
  assert.equal(session.resumeRestoredSession(), verification);
  await assert.rejects(session.authorized('/v1/sync/pull'), (error: unknown) => error instanceof AccountError && error.status === 401);
  assert.deepEqual(sent, ['/v1/auth/refresh', '/v1/me']);
  assert.deepEqual(session.state, { user, phase: 'reauth' });
  const saved = JSON.parse((await f.storage.getItemAsync(AUTH_STORAGE_KEY))!);
  assert.equal(saved.refresh, undefined);
});
test('crash marker allows only local access with no refresh replay', async () => {
  const f = fixture(); const user = await f.register('a@example.com');
  await f.storage.setItemAsync(AUTH_STORAGE_KEY, JSON.stringify({ user, phase: 'rotating' }));
  let requests = 0;
  const restored = new AccountSession({ request: async () => { requests++; return undefined; } }, f.storage);
  await restored.restore(); assert.equal(requests, 0); assert.equal(restored.state.user?.id, user.id);
  assert.equal(restored.state.phase, 'offline');
});
test('logout fences delayed refresh response; no token resurrection', async () => {
  const f = fixture(); await f.register('a@example.com');
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let sent!: () => void;
  const started = new Promise<void>(resolve => { sent = resolve; });
  let issued: string | undefined;
  const transport: AccountTransport = { request: async (...args) => { const result = await f.api.request(...args); if (args[0] === '/v1/auth/refresh') { issued = (result as { access_token: string }).access_token; sent(); await blocked; } return result; } };
  const s = new AccountSession(transport, f.storage);
  const restore = s.restore(); await started;
  await s.logout(); release(); await restore;
  assert.ok(issued);
  await assert.rejects(f.api.request('/v1/me', undefined, issued), e => e instanceof AccountError && e.status === 401);
  assert.equal(s.state.user, null); assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
});
test('dataset-scoped sync and consent requests cannot adopt a replacement account', async () => {
  const f = fixture();
  const sent: { path: string; method: string; owner: string }[] = [];
  const transport: AccountTransport = { request: async (path, body, access, method) => {
    if (path.startsWith('/v1/sync/')) {
      const owner = (await f.api.request('/v1/me', undefined, access) as { id: string }).id;
      sent.push({ path, method: method ?? 'GET', owner });
      return { accepted: true };
    }
    return f.api.request(path, body, access, method);
  } };
  const session = new AccountSession(transport, f.storage);
  const owner = await session.register('owner-a@example.com', password);
  await f.api.request('/v1/auth/register', { email: 'owner-b@example.com', password, agreements: CURRENT_AGREEMENTS });
  const requests = [
    { path: '/v1/sync/push', body: { operations: [] }, method: 'POST' },
    { path: '/v1/sync/consent', body: undefined, method: 'GET' },
    { path: '/v1/sync/consent', body: { device_id: 'synthetic-device' }, method: 'POST' },
    { path: '/v1/sync/consent', body: undefined, method: 'DELETE' },
    { path: '/v1/sync/photos/upload', body: { photo_id: 'synthetic-photo' }, method: 'POST' },
  ];
  const sqliteRead = Promise.withResolvers<void>();
  const rejected = requests.map(request => assert.rejects(
    sqliteRead.promise.then(() => session.authorized(request.path, request.body, request.method, undefined, owner.id)),
    (error: unknown) => error instanceof AccountError && error.code === 'account_mismatch'));
  const replacement = await session.login('owner-b@example.com', password);
  sqliteRead.resolve();
  await Promise.all(rejected);
  assert.equal(session.state.user?.id, replacement.id);
  assert.deepEqual(sent, []);
});

test('account switch while scoped work waits for session restore cannot send with the replacement', async () => {
  const f = fixture();
  const owner = await f.register('restore-owner-a@example.com');
  await f.api.request('/v1/auth/register', { email: 'restore-owner-b@example.com', password, agreements: CURRENT_AGREEMENTS });
  const sent: { path: string; owner: string }[] = [];
  const profileStarted = Promise.withResolvers<void>();
  const releaseProfile = Promise.withResolvers<void>();
  let holdProfile = true;
  const transport: AccountTransport = { request: async (path, body, access, method) => {
    if (path === '/v1/sync/pull') {
      const requestOwner = (await f.api.request('/v1/me', undefined, access) as { id: string }).id;
      sent.push({ path, owner: requestOwner });
      return { accepted: true };
    }
    if (path === '/v1/me' && holdProfile) {
      holdProfile = false;
      profileStarted.resolve();
      await releaseProfile.promise;
    }
    return f.api.request(path, body, access, method);
  } };
  const session = new AccountSession(transport, f.storage);
  const restore = session.restore({ localFirst: true });
  await profileStarted.promise;
  const work = session.authorized('/v1/sync/pull', {}, 'POST', undefined, owner.id);
  const replacement = await session.login('restore-owner-b@example.com', password);
  releaseProfile.resolve();
  await restore;
  await assert.rejects(work, (error: unknown) => error instanceof AccountError && error.status === 401);
  assert.equal(session.state.user?.id, replacement.id);
  assert.deepEqual(sent, []);
});

test('account switch during credential refresh cannot retry old dataset work with the new account', async () => {
  const f = fixture();
  const sent: { path: string; owner: string }[] = [];
  const refreshStarted = Promise.withResolvers<void>();
  const releaseRefresh = Promise.withResolvers<void>();
  let rejectFirst = true;
  const transport: AccountTransport = { request: async (path, body, access, method) => {
    if (path === '/v1/sync/push') {
      const owner = (await f.api.request('/v1/me', undefined, access) as { id: string }).id;
      sent.push({ path, owner });
      if (rejectFirst) { rejectFirst = false; throw new AccountError(401, 'synthetic_stale_token'); }
      return { accepted: true };
    }
    const result = await f.api.request(path, body, access, method);
    if (path === '/v1/auth/refresh') { refreshStarted.resolve(); await releaseRefresh.promise; }
    return result;
  } };
  const session = new AccountSession(transport, f.storage);
  const owner = await session.register('refresh-owner-a@example.com', password);
  await f.api.request('/v1/auth/register', { email: 'refresh-owner-b@example.com', password, agreements: CURRENT_AGREEMENTS });
  const work = session.authorized('/v1/sync/push', { operations: [] }, 'POST', undefined, owner.id);
  await refreshStarted.promise;
  const replacement = await session.login('refresh-owner-b@example.com', password);
  releaseRefresh.resolve();
  await assert.rejects(work, (error: unknown) => error instanceof AccountError && error.status === 401);
  assert.equal(session.state.user?.id, replacement.id);
  assert.deepEqual(sent, [{ path: '/v1/sync/push', owner: owner.id }]);
});

test('same-account credential refresh still retries a scoped sync request once', async () => {
  const f = fixture();
  const sent: { path: string; owner: string }[] = [];
  let refreshes = 0;
  let rejectFirst = true;
  const transport: AccountTransport = { request: async (path, body, access, method) => {
    if (path === '/v1/sync/push') {
      const owner = (await f.api.request('/v1/me', undefined, access) as { id: string }).id;
      sent.push({ path, owner });
      if (rejectFirst) { rejectFirst = false; throw new AccountError(401, 'synthetic_stale_token'); }
      return { accepted: true };
    }
    if (path === '/v1/auth/refresh') refreshes++;
    return f.api.request(path, body, access, method);
  } };
  const session = new AccountSession(transport, f.storage);
  const owner = await session.register('refresh-same-owner@example.com', password);
  assert.deepEqual(await session.authorized('/v1/sync/push', { operations: [] }, 'POST', undefined, owner.id), { accepted: true });
  assert.equal(refreshes, 1);
  assert.deepEqual(sent, [
    { path: '/v1/sync/push', owner: owner.id },
    { path: '/v1/sync/push', owner: owner.id },
  ]);
});

test('S-02 会话恢复等待期间取消：恢复原账号完成后也不发送 AI POST', async () => {
  const f = fixture();
  const owner = await f.register('restore-cancel@example.com');
  const refreshStarted = Promise.withResolvers<void>();
  const releaseRefresh = Promise.withResolvers<void>();
  let holdRefresh = true;
  const aiPosts: string[] = [];
  const transport: AccountTransport = { request: async (path, body, access, method) => {
    if (path === '/v1/auth/refresh' && holdRefresh) {
      holdRefresh = false;
      refreshStarted.resolve();
      await releaseRefresh.promise;
    }
    if (path === '/v1/ai/recipe-recommendations') {
      aiPosts.push((body as { operation_id: string }).operation_id);
      return { state: 'queued' };
    }
    return f.api.request(path, body, access, method);
  } };
  const session = new AccountSession(transport, f.storage);
  const restoring = session.restore({ localFirst: true });
  await refreshStarted.promise;
  const controller = new AbortController();
  const operationId = randomUUID();
  const pending = session.authorized('/v1/ai/recipe-recommendations', {
    operation_id: operationId, consent_version: 'recipe-send-v2', catalog_version: 'release-1', question: '晚餐', history: [],
  }, 'POST', undefined, owner.id, controller.signal);
  controller.abort();
  releaseRefresh.resolve();
  await restoring;
  await assert.rejects(pending, (error: unknown) => error instanceof AccountError && error.code === 'cancelled');
  assert.deepEqual(aiPosts, []);
  assert.equal(session.state.user?.id, owner.id);
});

test('403, 429, network failures stay distinct and do not trigger refresh retry', async () => {
  for (const status of [403, 429, 0, 503]) {
    const f = fixture(); await f.register('a@example.com');
    let refreshes = 0; let fail = false;
    const transport: AccountTransport = { request: async (...args) => { if (args[0] === '/v1/auth/refresh') refreshes++; if (fail) throw new AccountError(status, 'synthetic'); return f.api.request(...args); } };
    const s = new AccountSession(transport, f.storage); await s.restore(); fail = true;
    await assert.rejects(s.me(), e => e instanceof AccountError && e.status === status);
    assert.equal(refreshes, 1); assert.ok(s.state.user);
  }
});
test('password change and deletion clear session while local data keys remain', async () => {
  const f = fixture(); await f.register('a@example.com');
  await f.session.changePassword(password, 'New-Synthetic-Password');
  assert.equal(f.session.state.user, null);
  await f.session.login('a@example.com', 'New-Synthetic-Password');
  await f.session.deleteAccount('New-Synthetic-Password');
  assert.equal(f.session.state.user, null);
});
test('account registry keeps independent datasets and excludes the old shared and restored test data', async () => {
  const temp = makeTempDir('account-datasets-');
  const registryPath = join(temp.dir, 'registry.sqlite');
  const opened = await openNodeDb(registryPath);
  try {
    await opened.db.execAsync(`
      CREATE TABLE datasets(dataset_id TEXT PRIMARY KEY, owner_user_id TEXT UNIQUE, db_name TEXT, root TEXT, legacy INTEGER NOT NULL);
      CREATE TABLE dataset_active_restores(owner_user_id TEXT PRIMARY KEY, dataset_id TEXT);
      CREATE TABLE dataset_claims(dataset_id TEXT PRIMARY KEY, owner_user_id TEXT, stage TEXT, manifest_json TEXT);
      INSERT INTO datasets VALUES
        ('legacy','legacy-owner','health_data.sqlite','',1),
        ('restore-copy',NULL,'restore.sqlite','datasets/restore-copy',0),
        ('guest-data',NULL,'guest.sqlite','datasets/guest-data',0),
        ('existing','returning','existing.sqlite','datasets/existing',0);
      INSERT INTO dataset_active_restores VALUES ('legacy-owner','restore-copy');
      INSERT INTO dataset_claims VALUES ('legacy','pending-owner','backing_up',NULL);
    `);
    const legacy = await openNodeDb(join(temp.dir, 'health_data.sqlite'));
    const existing = await openNodeDb(join(temp.dir, 'existing.sqlite'));
    try {
      await legacy.db.runAsync(`INSERT INTO meals
        (id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at)
        VALUES ('test-meal','test-op',1,0,'2026-01-01','local_saved',1,1)`);
      await legacy.db.runAsync(`INSERT INTO health_profiles VALUES ('local',1,'{"weightKg":64}','eligible',1)`);
      await existing.db.runAsync("INSERT INTO app_settings VALUES ('owner-fixture','returning')");

      const registry = new DatasetRegistry(opened.db, randomUUID);
      await registry.init();
      const [fresh, concurrent] = await Promise.all([registry.getOrCreate('new-user'), registry.getOrCreate('new-user')]);
      assert.deepEqual({ ...fresh }, { ...concurrent });
      assert.equal(fresh.db_name, `dataset_${fresh.dataset_id}.sqlite`);
      assert.equal(fresh.root, `datasets/${fresh.dataset_id}`);
      const knownPaths = ['health_data.sqlite', 'restore.sqlite', 'guest.sqlite', 'existing.sqlite'];
      const formerOwner = await registry.getOrCreate('legacy-owner');
      const pendingOwner = await registry.getOrCreate('pending-owner');
      for (const dataset of [fresh, formerOwner, pendingOwner]) assert.ok(!knownPaths.includes(dataset.db_name));
      assert.equal(new Set([fresh.root, formerOwner.root, pendingOwner.root]).size, 3);
      const returning = await registry.getOrCreate('returning');
      assert.equal(returning.db_name, 'existing.sqlite');
      assert.equal(returning.root, 'datasets/existing');
      assert.equal((await existing.db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', ['owner-fixture']))?.value, 'returning');

      const freshDb = await openNodeDb(join(temp.dir, fresh.db_name));
      try {
        for (const table of ['meals', 'health_profiles', 'nutrition_plans', 'meal_photos', 'ai_jobs']) {
          assert.equal(await freshDb.db.getFirstAsync(`SELECT 1 FROM ${table}`), null);
        }
      } finally { freshDb.close(); }
      assert.ok(await legacy.db.getFirstAsync('SELECT id FROM meals'));
      assert.ok(await legacy.db.getFirstAsync('SELECT input_json FROM health_profiles'));
      assert.notEqual(nodeFileOps(temp.dir).toUri('photos/same.jpg'), nodeFileOps(join(temp.dir, fresh.root)).toUri('photos/same.jpg'));

      const reopened = await openNodeDb(registryPath);
      try {
        const afterRestart = new DatasetRegistry(reopened.db, randomUUID);
        await afterRestart.init();
        assert.deepEqual({ ...await afterRestart.getOrCreate('new-user') }, { ...fresh });
        assert.deepEqual({ ...await afterRestart.getOrCreate('legacy-owner') }, { ...formerOwner });
        assert.deepEqual({ ...await afterRestart.getOrCreate('returning') }, { ...returning });
      } finally { reopened.close(); }
    } finally { existing.close(); legacy.close(); }
  } finally { opened.close(); temp.cleanup(); }
});
test('dataset close drains in-flight callback and blocks late writes after switch', async () => {
  const lease = new DatasetLease(); let release!: () => void; let written = false;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const old = lease.run(async () => { await hold; written = true; });
  const closing = lease.close();
  await assert.rejects(lease.run(async () => 'late callback'));
  assert.equal(written, false); release(); await old; await closing;
  assert.equal(written, true); assert.throws(() => lease.assert());
});

test('revocation on another device clears credentials but preserves cached local owner', async () => {
  const f = fixture(); const owner = await f.register('a@example.com');
  const other = new AccountSession(f.api, memorySecretStorage());
  await other.login('a@example.com', password); await other.logout(true);
  await assert.rejects(f.session.me(), e => e instanceof AccountError && e.status === 401);
  assert.equal(f.session.state.phase, 'reauth'); assert.equal(f.session.state.user?.id, owner.id);
  assert.equal(JSON.parse((await f.storage.getItemAsync(AUTH_STORAGE_KEY))!).refresh, undefined);
});

test('in-flight synthetic recognition cancelled before switching stays uncertain and never replays', async () => {
  const { makeEnv, writeFakePhoto, okCompletion, VALID_RECOGNITION } = await import('./helpers/nodeAdapters.ts');
  const { submitPhoto } = await import('../src/application/submitPhoto.ts');
  const { authorizeJobs } = await import('../src/infrastructure/persistence/mealRepository.ts');
  const { runPendingJobs } = await import('../src/application/jobRunner.ts');
  const { withMaintenance } = await import('../src/infrastructure/maintenanceLock.ts');
  const env = await makeEnv();
  let release!: () => void; let sent!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { sent = resolve; });
  env.setResponder(async () => { sent(); await waiting; return okCompletion(VALID_RECOGNITION); });
  env.enableAi();
  const meal = await submitPhoto(env.deps, { clientOpId: env.deps.newId(), sourceUri: await writeFakePhoto(env.srcDir, 'synthetic.jpg'), captureSource: 'library', width: 1, height: 1 });
  const job = await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [meal.mealId]);
  await authorizeJobs(env.deps.db, [job!.id], (await env.deps.visionGateway?.identity())!, env.deps.now(), 'manual');
  const controller = new AbortController();
  const run = runPendingJobs(env.deps, { targetJobId: job!.id, trigger: 'manual', signal: controller.signal });
  await started; controller.abort(); release();
  await withMaintenance(async () => undefined); await run;
  const consent = await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents WHERE job_id=?', [job!.id]);
  assert.equal(consent?.state, 'granted');
  assert.ok(await env.deps.db.getFirstAsync('SELECT 1 FROM app_settings WHERE key=?', ['ai_gateway_operation:' + job!.id]));
  const calls = env.calls.length;
  await runPendingJobs(env.deps, { localOnly: true, trigger: 'app_start' });
  assert.equal(env.calls.length, calls);
  assert.equal(await env.deps.db.getFirstAsync('SELECT id FROM food_items WHERE meal_id=?', [meal.mealId]), null);
  env.cleanup();
});

test('expired access requests converge on one refresh without parsing opaque tokens', async () => {
  const f = fixture(); await f.register('expiry@example.com');
  let now = Date.now(); let refreshes = 0;
  const transport: AccountTransport = { request: async (...args) => {
    if (args[0] === '/v1/auth/refresh') refreshes++;
    return f.api.request(...args);
  } };
  const s = new AccountSession(transport, f.storage, () => now);
  await s.restore(); now += 601000;
  await Promise.all(Array.from({ length: 12 }, () => s.me()));
  assert.equal(refreshes, 2); assert.equal(s.state.phase, 'ready');
});
test('HTTP client follows M2-A routes, bearer header and DELETE body; errors redact response', async () => {
  const sent: { path: string; method: string; body: unknown }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer opaque-test-value');
    sent.push({ path: String(input), method: init!.method!, body: JSON.parse(init!.body as string) });
    return new Response(null, { status: 204 });
  };
  const client = createAccountHttp('https://account.example.com', fetcher);
  await client.request('/v1/auth/password/change', { current_password: 'synthetic-current', password: 'synthetic-new' }, 'opaque-test-value');
  await client.request('/v1/me', { password: 'synthetic-new' }, 'opaque-test-value', 'DELETE');
  assert.equal(sent[0]!.method, 'POST'); assert.equal(sent[1]!.method, 'DELETE');
  assert.deepEqual(sent[1]!.body, { password: 'synthetic-new' });
  const bad = createAccountHttp('https://account.example.com', async () => new Response('synthetic-sensitive-secret', { status: 429 }));
  await assert.rejects(bad.request('/v1/auth/login', {}), e => e instanceof AccountError && e.kind === 'limited' && !e.message.includes('secret'));
});

test('incorrect current passwords keep the authenticated session without refresh', async () => {
  const f = fixture();
  const owner = await f.register('a@example.com');
  let refreshes = 0;
  const transport: AccountTransport = { request: async (...args) => {
    if (args[0] === '/v1/auth/refresh') refreshes++;
    return f.api.request(...args);
  } };
  const session = new AccountSession(transport, f.storage);
  await session.restore();
  const saved = await f.storage.getItemAsync(AUTH_STORAGE_KEY);
  for (const attempt of [
    () => session.changePassword('Wrong-Password-1234', 'New-Synthetic-Password'),
    () => session.deleteAccount('Wrong-Password-1234'),
  ]) {
    await assert.rejects(attempt, (e: unknown) => e instanceof AccountError && e.code === 'incorrect_password');
    assert.equal(session.state.phase, 'ready');
    assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), saved);
  }
  assert.equal(refreshes, 1);
  assert.equal((await session.me()).id, owner.id);
});

test('logout revokes only this refresh family when the access token has expired', async () => {
  const f = fixture();
  let now = 1000;
  let rotatedRefresh: string | undefined;
  const transport: AccountTransport = { request: async (...args) => {
    const result = await f.api.request(...args);
    if (args[0] === '/v1/auth/refresh') rotatedRefresh = (result as { refresh_token: string }).refresh_token;
    return result;
  } };
  const session = new AccountSession(transport, f.storage, () => now);
  await session.register('a@example.com', password);
  const other = await f.api.request('/v1/auth/login', { email: 'a@example.com', password }) as { access_token: string };
  now += 601000;
  assert.equal(await session.logout(), true);
  assert.equal(session.state.user, null);
  assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
  assert.ok(rotatedRefresh);
  await assert.rejects(f.api.request('/v1/auth/refresh', { refresh_token: rotatedRefresh }));
  assert.ok(await f.api.request('/v1/me', undefined, other.access_token));
});


test('5xx during restore preserves only the previously verified owner; a rejected session does not', async () => {
  const f = fixture();
  const user = await f.register('owner@example.com');
  const saved = (await f.storage.getItemAsync(AUTH_STORAGE_KEY))!;
  for (const [status, phase] of [[503, 'offline'], [401, 'reauth']] as const) {
    await f.storage.setItemAsync(AUTH_STORAGE_KEY, saved);
    let dispatched = 0;
    const s = new AccountSession({ request: async () => { dispatched++; throw new AccountError(status, 'fixture'); } }, f.storage);
    await s.restore();
    assert.equal(s.state.phase, phase);
    assert.equal(s.state.user?.id, user.id);
    await assert.rejects(s.authorized('/v1/ai/recipe-recommendations', {}));
    assert.equal(dispatched, 1);
    if (phase === 'offline') {
      await assert.rejects(s.login('other@example.com', password));
      assert.equal(s.state.user?.id, user.id);
      assert.equal(s.state.phase, 'offline');
      assert.equal(await s.logout(), false);
      assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
    }
  }
});

test('logout on a network failure signs out locally and returns unconfirmed revocation', async () => {
  const f = fixture();
  const s = new AccountSession({ request: async (...args) => {
    if (args[0] === '/v1/auth/logout') throw new AccountError(0, 'network');
    return f.api.request(...args);
  } }, f.storage);
  await s.register('a@example.com', password);
  assert.equal(await s.logout(), false);
  assert.equal(s.state.phase, 'signed_out');
  assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
});

test('agreement receipts survive logout and are scoped to the authenticated account', async () => {
  const f = fixture();
  await f.api.request('/v1/auth/register', { email: 'existing@example.com', password });
  const login = () => f.session.login('existing@example.com', password);
  const needsAgreement = (e: unknown) => e instanceof AccountError && e.code === 'agreements_required';
  await assert.rejects(login, needsAgreement);
  assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
  await assert.rejects(f.session.authorized('/v1/ai/recipe-recommendations', {}), needsAgreement);
  await f.session.login('existing@example.com', password, true);
  const receipt = f.session.state.user?.agreements;
  assert.ok(receipt);
  assert.equal(receipt.terms_version, CURRENT_AGREEMENTS.terms_version);
  assert.equal(receipt.privacy_version, CURRENT_AGREEMENTS.privacy_version);
  await f.session.logout();
  assert.deepEqual((await f.session.login('existing@example.com', password)).agreements, receipt);
});

test('agreement endpoint version errors identify server incompatibility without mislabeling other requests', async () => {
  for (const status of [400, 404, 422]) {
    const api = createAccountHttp('https://account.example.com', async () => new Response(null, { status }));
    await assert.rejects(api.request('/v1/me/agreements', CURRENT_AGREEMENTS, 'opaque-test-value', 'PUT'), e =>
      e instanceof AccountError && e.code === 'agreement_api_unsupported'
      && /账号服务版本暂不支持保存协议记录/.test(e.message)
      && !e.message.includes('请检查输入内容'));
  }
  const login = createAccountHttp('https://account.example.com', async () => new Response(null, { status: 422 }));
  await assert.rejects(login.request('/v1/auth/login', {}), e =>
    e instanceof AccountError && e.code === 'request_failed'
    && !e.message.includes('账号服务版本暂不支持保存协议记录'));
});

test('hosted login and registration omit sync consent while registration submits the general agreements', async () => {
  const storage = memorySecretStorage();
  const user = { id: 'owner', email: 'owner@example.com', status: 'active', agreements: { ...CURRENT_AGREEMENTS, accepted_at: 1 } };
  const requests: { path: string; body: unknown }[] = [];
  const api = createAccountHttp('https://account.example.com', async (url, options) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/me') return Response.json(user);
    assert.ok(path === '/v1/auth/login' || path === '/v1/auth/register');
    requests.push({ path, body: JSON.parse(String(options?.body)) });
    return Response.json({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh', expires_in: 60, token_type: 'bearer' },
      { status: path === '/v1/auth/register' ? 201 : 200 });
  });
  const session = new AccountSession(api, storage);
  const credentials = { email: user.email, password, device_id: 'qingshi-android' };
  await session.login(user.email, password);
  assert.equal(session.state.phase, 'ready');
  assert.ok(await storage.getItemAsync(AUTH_STORAGE_KEY));
  await session.register(user.email, password, true);
  assert.equal(session.state.phase, 'ready');
  assert.deepEqual(requests, [
    { path: '/v1/auth/login', body: credentials },
    { path: '/v1/auth/register', body: { ...credentials, agreements: CURRENT_AGREEMENTS } },
  ]);
});

test('a server-rejected logout access token is refreshed after the local session is cleared', async () => {
  const f = fixture();
  const requests: string[] = [];
  const s = new AccountSession({ request: async (...args) => {
    const [path] = args;
    if (path === '/v1/auth/logout' || path === '/v1/auth/refresh') {
      assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
      requests.push(path);
      if (requests.length === 1) throw new AccountError(401, 'auth');
    }
    return f.api.request(...args);
  } }, f.storage);
  await s.register('a@example.com', password);
  assert.equal(await s.logout(), true);
  assert.deepEqual(requests, ['/v1/auth/logout', '/v1/auth/refresh', '/v1/auth/logout']);
});

test('older password endpoints returning 401 are distinguished from expired access', async () => {
  const f = fixture();
  let refreshes = 0;
  const s = new AccountSession({ request: async (...args) => {
    if (args[0] === '/v1/auth/refresh') refreshes++;
    if (args[0] === '/v1/auth/password/change') throw new AccountError(401, 'auth');
    return f.api.request(...args);
  } }, f.storage);
  await s.register('a@example.com', password);
  await assert.rejects(s.changePassword('Wrong-Password-1234', 'Synthetic-New-Password'),
    (e: unknown) => e instanceof AccountError && e.code === 'incorrect_password');
  assert.equal(refreshes, 0);
  assert.equal(s.state.phase, 'ready');
});

test('确认注销后持久化待清理标记，重开注册表仍可重试且不影响另一账号', async () => {
  const temp = makeTempDir('qingshi-account-deletion-');
  const dbPath = join(temp.dir, 'registry.sqlite');
  const first = await openNodeDb(dbPath);
  const registry = new DatasetRegistry(first.db, randomUUID);
  const { session, register } = fixture();
  try {
    await registry.init();
    const user = await register('delete-dataset@example.test');
    const target = await registry.getOrCreate(user.id);
    const other = await registry.getOrCreate('other');
    await assert.rejects(session.deleteAccount('incorrect-Synthetic-Password', () => registry.markDeletion(user.id)));
    assert.deepEqual(await registry.pendingDeletions(), []);
    await session.deleteAccount(password, () => registry.markDeletion(user.id));
    assert.equal(session.state.phase, 'signed_out');
    first.close();
    const next = await openNodeDb(dbPath);
    try {
      const resumed = new DatasetRegistry(next.db, randomUUID);
      await resumed.init();
      assert.deepEqual((await resumed.pendingDeletions()).map(row => row.dataset_id), [target.dataset_id]);
      await resumed.finishDeletion(user.id);
      assert.deepEqual(await resumed.pendingDeletions(), []);
      await assert.rejects(resumed.getOrCreate(user.id), /已注销/);
      assert.equal((await resumed.getOrCreate('other')).dataset_id, other.dataset_id);
    } finally { next.close(); }
  } finally { temp.cleanup(); }
});

test('a profile response that arrives during the ready write preserves the rotated refresh token', async () => {
  const f = fixture();
  await f.register('fixture@example.com');
  const old = JSON.parse((await f.storage.getItemAsync(AUTH_STORAGE_KEY))!).refresh;
  let hit!: () => void, unlock!: () => void;
  const writing = new Promise<void>(resolve => { hit = resolve; });
  const gate = new Promise<void>(resolve => { unlock = resolve; });
  const write = f.storage.setItemAsync;
  let intercepted = false;
  f.storage.setItemAsync = async (key, value) => {
    if (key === AUTH_STORAGE_KEY && JSON.parse(value).phase === 'ready' && !intercepted) {
      intercepted = true;
      hit();
      await gate;
    }
    await write(key, value);
  };
  const refreshing = f.session.refresh();
  await writing;
  const states: string[] = [];
  const unsubscribe = f.session.subscribe(state => states.push(state.phase));
  const profile = f.session.me();
  unlock();
  await Promise.all([refreshing, profile]);
  unsubscribe();
  const saved = JSON.parse((await f.storage.getItemAsync(AUTH_STORAGE_KEY))!);
  assert.equal(saved.phase, 'ready');
  assert.ok(saved.refresh && saved.refresh !== old);
  assert.ok(states.includes('ready'));
  await f.session.refresh();
});
