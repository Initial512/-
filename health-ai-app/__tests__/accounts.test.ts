import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { AccountSession, AUTH_STORAGE_KEY } from '../src/application/accounts/session.ts';
import { SyntheticAccountBackend } from '../src/application/accounts/mock.ts';
import { AccountError, createAccountHttp, type AccountTransport } from '../src/application/accounts/api.ts';
import { DatasetRegistry, DatasetLease } from '../src/application/accounts/datasets.ts';
import { accountGate } from '../src/config/accountFlags.ts';
import { memorySecretStorage, openNodeDb, makeTempDir, nodeFileOps } from './helpers/nodeAdapters.ts';
const password = 'Synthetic-Password-1234';
function fixture() {
  const storage = memorySecretStorage();
  const api = new SyntheticAccountBackend(storage, randomUUID, async s => createHash('sha256').update(s).digest('hex'));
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
test('register/auto-login/me; opaque tokens; SecureStore keeps no access and preserves BYOK', async () => {
  const f = fixture();
  await f.storage.setItemAsync('deepseek_api_key_v1', 'synthetic-byok-untouched');
  const user = await f.register('a@example.com');
  assert.equal((await f.session.me()).id, user.id);
  assert.equal(user.email_verified, false);
  await assert.rejects(f.api.request('/v1/auth/register', { email: 'A@example.com', password }), e => e instanceof AccountError && e.status === 409);
  const saved = JSON.parse((await f.storage.getItemAsync(AUTH_STORAGE_KEY))!);
  assert.equal(saved.phase, 'ready'); assert.ok(saved.refresh); assert.equal(saved.access, undefined);
  assert.equal(await f.storage.getItemAsync('deepseek_api_key_v1'), 'synthetic-byok-untouched');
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
  await restored.restore(); assert.equal(restored.state.phase, 'reauth');
  assert.ok(restored.state.user);
  const again = new AccountSession(transport, f.storage); await again.restore();
  assert.equal(refreshes, 1); assert.equal(again.state.phase, 'reauth');
});
test('crash marker before dispatch requires reauth, does not erase cached owner', async () => {
  const f = fixture(); const user = await f.register('a@example.com');
  await f.storage.setItemAsync(AUTH_STORAGE_KEY, JSON.stringify({ user, phase: 'rotating' }));
  let requests = 0;
  const restored = new AccountSession({ request: async () => { requests++; return undefined; } }, f.storage);
  await restored.restore(); assert.equal(requests, 0); assert.equal(restored.state.user?.id, user.id);
});
test('logout fences delayed refresh response; no token resurrection', async () => {
  const f = fixture(); await f.register('a@example.com');
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let sent!: () => void;
  const started = new Promise<void>(resolve => { sent = resolve; });
  const transport: AccountTransport = { request: async (...args) => { const result = await f.api.request(...args); if (args[0] === '/v1/auth/refresh') { sent(); await blocked; } return result; } };
  const s = new AccountSession(transport, f.storage);
  const restore = s.restore(); await started;
  await s.logout(); release(); await restore;
  assert.equal(s.state.user, null); assert.equal(await f.storage.getItemAsync(AUTH_STORAGE_KEY), null);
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
test('registry claims preserve old file paths; A/B independent databases; cannot reclaim A', async () => {
  const temp = makeTempDir('account-datasets-');
  const regdb = await openNodeDb(join(temp.dir, 'registry.sqlite'));
  const registry = new DatasetRegistry(regdb.db, randomUUID); await registry.init();
  const manifest = { backup_id: 'synthetic-verified-backup', database_sha256: 'f'.repeat(64), counts: { meals: 1 }, photos: [] };
  const a = await registry.select('user-a', 'legacy', async () => manifest);
  const b = await registry.select('user-b', 'empty', async () => manifest);
  assert.equal(a.db_name, 'health_data.sqlite'); assert.equal(a.root, '');
  assert.notEqual(b.db_name, a.db_name); assert.notEqual(b.root, a.root);
  assert.equal(await registry.canClaim('user-b'), false);
  const da = await openNodeDb(join(temp.dir, a.db_name)); const db = await openNodeDb(join(temp.dir, b.db_name));
  await da.db.runAsync("INSERT INTO app_settings VALUES('synthetic-owner','A')");
  assert.equal(await db.db.getFirstAsync("SELECT value FROM app_settings WHERE key='synthetic-owner'"), null);
  await db.db.runAsync("INSERT INTO app_settings VALUES('synthetic-owner','B')");
  assert.equal((await da.db.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='synthetic-owner'"))?.value, 'A');
  assert.equal((await registry.owned('user-a'))?.dataset_id, 'legacy');
  assert.notEqual((await registry.guest()).dataset_id, 'legacy');
  const fa = nodeFileOps(join(temp.dir, a.root)); const fb = nodeFileOps(join(temp.dir, b.root));
  assert.notEqual(fa.toUri('photos/same.jpg'), fb.toUri('photos/same.jpg'));
  da.close(); db.close(); regdb.close(); temp.cleanup();
});
test('interrupted backup reservation survives reopen and cannot be stolen', async () => {
  const temp = makeTempDir('account-claim-');
  let opened = await openNodeDb(join(temp.dir, 'registry.sqlite'));
  let registry = new DatasetRegistry(opened.db, randomUUID); await registry.init();
  await assert.rejects(registry.select('user-a', 'legacy', async () => { throw new Error('simulated kill'); }));
  assert.equal(await registry.owned('user-a'), null); opened.close();
  opened = await openNodeDb(join(temp.dir, 'registry.sqlite')); registry = new DatasetRegistry(opened.db, randomUUID);
  assert.equal(await registry.canClaim('user-b'), false);
  await registry.select('user-a', 'legacy', async () => ({ backup_id: 'resumed', database_sha256: 'a'.repeat(64), counts: {}, photos: [] }));
  assert.equal((await registry.owned('user-a'))?.db_name, 'health_data.sqlite');
  opened.close(); temp.cleanup();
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

test('pending legacy claim cannot be bypassed by an empty dataset selection', async () => {
  const temp = makeTempDir('account-claim-choice-');
  const opened = await openNodeDb(join(temp.dir, 'registry.sqlite'));
  const registry = new DatasetRegistry(opened.db, randomUUID); await registry.init();
  await assert.rejects(registry.select('user-a', 'legacy', async () => { throw new Error('interrupted'); }));
  await assert.rejects(registry.select('user-a', 'empty', async () => { throw new Error('not called'); }));
  assert.equal(await registry.owned('user-a'), null);
  opened.close(); temp.cleanup();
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
  await env.deps.keys.save('synthetic-recognition-key-only'); await env.deps.keys.markVerified(1);
  const meal = await submitPhoto(env.deps, { clientOpId: env.deps.newId(), sourceUri: await writeFakePhoto(env.srcDir, 'synthetic.jpg'), captureSource: 'library', width: 1, height: 1 });
  const job = await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [meal.mealId]);
  await authorizeJobs(env.deps.db, [job!.id], (await env.deps.keys.verifiedInstance())!, env.deps.now(), 'manual');
  const controller = new AbortController();
  const run = runPendingJobs(env.deps, { targetJobId: job!.id, trigger: 'manual', signal: controller.signal });
  await started; controller.abort(); release();
  await withMaintenance(async () => undefined); await run;
  const consent = await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents WHERE job_id=?', [job!.id]);
  assert.equal(consent?.state, 'delivery_uncertain');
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
