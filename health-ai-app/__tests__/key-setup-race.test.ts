/** SEC-01: real application APIs, temporary SQLite and memory SecureStore; no live transport. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteApiKey, scanForKeyLeak } from '../src/application/keyAndMaintenance.ts';
import { confirmKeySetup, readKeyStatus, retestSavedKey } from '../src/application/keySetup.ts';
import { withKeyGate } from '../src/application/keyGate.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { getKeyPauseReason, listActiveMeals, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { API_KEY_INSTANCE_STORAGE_KEY, API_KEY_STORAGE_KEY, API_KEY_VERIFIED_STORAGE_KEY, createApiKeyStore } from '../src/infrastructure/secrets/apiKeyStore.ts';
import { getLogEntries } from '../src/infrastructure/logging/logger.ts';
import { hangUntilAborted, makeEnv, okCompletion, TEST_KEY, VALID_RECOGNITION, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

const NEW_KEY = 'sk-synthetic-sec01-new-credential';
const agreed = { agreed: true } as const;
type Response = ReturnType<typeof okCompletion>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((r, fail) => { resolve = r; reject = fail; });
  return { promise, resolve, reject };
}

async function withEnv(work: (env: TestEnv) => Promise<void>) {
  const env = await makeEnv();
  try { await work(env); } finally { env.cleanup(); }
}

function pendingResponse(env: TestEnv) {
  const response = deferred<Response>();
  const sent = deferred<void>();
  env.setResponder(() => { sent.resolve(); return response.promise; });
  return { response, sent };
}

async function assertDeleted(env: TestEnv) {
  assert.equal(env.secrets.dump().size, 0);
  assert.equal((await readKeyStatus(env.deps)).kind, 'none');
  assert.equal(await env.deps.keys.verifiedAt(), null);
  assert.equal(await env.deps.keys.verifiedInstance(), null);
  assert.equal(await getKeyPauseReason(env.deps.db), null);
}

async function queue(env: TestEnv, name: string) {
  return submitPhoto(env.deps, { clientOpId: name, sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'camera', width: 10, height: 10, capturedAtUtc: null, recognizeWithConsent: true });
}

test('SEC-01: deletion completed before old verification succeeds must leave SecureStore empty', async () => {
  const env = await makeEnv();
  const response = deferred<ReturnType<typeof okCompletion>>();
  const sent = deferred<void>();
  env.setResponder(() => { sent.resolve(); return response.promise; });
  try {
    const verification = confirmKeySetup(env.deps, TEST_KEY, { agreed: true });
    await sent.promise;
    await deleteApiKey(env.deps);
    assert.equal(env.secrets.dump().size, 0);
    response.resolve(okCompletion('synthetic verification response'));
    await verification;
    assert.equal(env.secrets.dump().size, 0, 'late verification must not restore deleted credentials');
    assert.equal((await readKeyStatus(env.deps)).kind, 'none');
    assert.equal(await env.deps.keys.verifiedInstance(), null);
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});

for (const existing of [false, true]) {
  for (const reply of ['success', 'auth', 'server', 'network'] as const) {
    test(`SEC-01: delete during ${existing ? 'replacement' : 'first setup'}, late ${reply} cannot restore any Key state`, async () => withEnv(async env => {
      if (existing) { await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t); }
      const { response, sent } = pendingResponse(env);
      const old = confirmKeySetup(env.deps, existing ? NEW_KEY : TEST_KEY, agreed);
      await sent.promise;
      await deleteApiKey(env.deps);
      await assertDeleted(env);
      if (reply === 'network') {
        // A rejected response, without real network or credential data in the exception.
        response.reject(new Error('synthetic network failure'));
      } else response.resolve(reply === 'success' ? okCompletion('synthetic ok') : { status: reply === 'auth' ? 401 : 500, body: '{}' });
      assert.equal((await old).kind, 'superseded');
      await assertDeleted(env);
      assert.equal(env.calls.length, 1);
      assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_request_attempts'))!.n, 0);
    }));
  }
}

test('SEC-01: old setup retains the existing single-test busy rule; an explicit subsequent new/same Key save works', async () => withEnv(async env => {
  const { response, sent } = pendingResponse(env);
  const old = confirmKeySetup(env.deps, TEST_KEY, agreed);
  await sent.promise;
  await deleteApiKey(env.deps);
  assert.deepEqual(await confirmKeySetup(env.deps, NEW_KEY, agreed), { kind: 'busy' });
  assert.equal(env.calls.length, 1, 'no second validation request while the old request remains in flight');
  response.resolve(okCompletion('synthetic ok'));
  assert.equal((await old).kind, 'superseded');
  env.setResponder(async () => okCompletion('synthetic ok'));
  assert.equal((await confirmKeySetup(env.deps, NEW_KEY, agreed)).kind, 'verified');
  const first = await env.deps.keys.verifiedInstance();
  assert.ok(first);
  assert.equal(await env.deps.keys.load(), NEW_KEY);
  assert.equal((await confirmKeySetup(env.deps, NEW_KEY, agreed)).kind, 'verified');
  assert.notEqual(await env.deps.keys.verifiedInstance(), first, 'same Key save still rotates the instance');
  assert.equal(env.calls.length, 3);
  await deleteApiKey(env.deps); // save then delete
  await assertDeleted(env);
  assert.equal((await confirmKeySetup(env.deps, TEST_KEY, agreed)).kind, 'verified'); // delete then save
  assert.equal(await env.deps.keys.load(), TEST_KEY);
  assert.equal(env.calls.length, 4);
}));

for (const reply of ['success', 'auth', 'server'] as const) {
  test(`SEC-01: late saved-Key retest ${reply} cannot verify or pause after deletion`, async () => withEnv(async env => {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    await setKeyPauseReason(env.deps.db, 'auth');
    const { response, sent } = pendingResponse(env);
    const old = retestSavedKey(env.deps, agreed);
    await sent.promise;
    await deleteApiKey(env.deps);
    response.resolve(reply === 'success' ? okCompletion('synthetic ok') : { status: reply === 'auth' ? 401 : 500, body: '{}' });
    assert.equal((await old).kind, 'superseded');
    await assertDeleted(env);
    assert.equal(env.calls.length, 1);
  }));
}

test('SEC-01: deletion queued before a ready commit is checked again inside the gate', async () => withEnv(async env => {
  const { response, sent } = pendingResponse(env);
  const old = confirmKeySetup(env.deps, TEST_KEY, agreed);
  await sent.promise;
  const entered = deferred<void>(); const release = deferred<void>();
  const blocker = withKeyGate(() => { entered.resolve(); return release.promise; });
  await entered.promise;
  const deletion = deleteApiKey(env.deps);
  response.resolve(okCompletion('synthetic ok'));
  // Drain the response parsing microtasks while delete and the late commit queue behind blocker.
  await new Promise<void>(resolve => setImmediate(resolve));
  release.resolve();
  await blocker; await deletion;
  assert.equal((await old).kind, 'superseded');
  await assertDeleted(env);
}));

test('SEC-01: failed deletion invalidates old work and keeps fail-closed pause; explicit retry is possible', async () => withEnv(async env => {
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const original = await env.deps.keys.verifiedInstance();
  const { response, sent } = pendingResponse(env);
  const old = confirmKeySetup(env.deps, NEW_KEY, agreed);
  await sent.promise;
  const remove = env.deps.keys.remove;
  env.deps.keys.remove = async () => { throw new Error('synthetic storage failure'); };
  await assert.rejects(deleteApiKey(env.deps), /synthetic storage failure/);
  response.resolve(okCompletion('synthetic ok'));
  assert.equal((await old).kind, 'superseded');
  assert.equal(await env.deps.keys.load(), TEST_KEY);
  assert.equal(await env.deps.keys.verifiedInstance(), original);
  assert.equal(await getKeyPauseReason(env.deps.db), 'unverified');
  assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
  env.deps.keys.remove = remove;
  await deleteApiKey(env.deps);
  await assertDeleted(env);
}));

test('SEC-01: cancellation after transport starts prevents saving even when fakeFetch ignores abort', async () => withEnv(async env => {
  const { response, sent } = pendingResponse(env);
  const controller = new AbortController();
  const old = confirmKeySetup(env.deps, TEST_KEY, agreed, controller.signal);
  await sent.promise;
  controller.abort();
  response.resolve(okCompletion('synthetic ok'));
  assert.equal((await old).kind, 'superseded');
  await assertDeleted(env);
  assert.equal(env.calls.length, 1, 'already sent HTTP is not claimed to be unsent');
}));

for (const mode of ['success', 'network', 'timeout'] as const) {
  test(`SEC-01: in-flight recognition ${mode} settles once before delete; queued work cannot send with the old Key`, async t => withEnv(async env => {
    if (mode === 'timeout') t.mock.timers.enable({ apis: ['setTimeout'] });
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    await queue(env, 'active.jpg'); await queue(env, 'waiting.jpg');
    const { response, sent } = pendingResponse(env);
    if (mode === 'timeout') env.setResponder((_call, signal) => { sent.resolve(); return hangUntilAborted(signal); });
    const running = runPendingJobs(env.deps, { maxJobs: 1, timeoutMs: 50 });
    await sent.promise;
    let deleted = false;
    const deletion = deleteApiKey(env.deps).then(() => { deleted = true; });
    const waiting = runPendingJobs(env.deps, { trigger: 'automatic' });
    assert.equal(deleted, false, 'existing in-flight gate/settlement behavior remains intact');
    if (mode === 'timeout') t.mock.timers.tick(50);
    else if (mode === 'network') response.reject(new Error('synthetic network failure'));
    else response.resolve(okCompletion(VALID_RECOGNITION));
    await running; await deletion; await waiting;
    await assertDeleted(env);
    await runPendingJobs(env.deps, { trigger: 'automatic' });
    assert.equal(env.calls.length, 1);
    const attempts = await env.deps.db.getAllAsync<{ outcome: string }>('SELECT outcome FROM job_request_attempts');
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0]!.outcome, mode === 'success' ? 'succeeded' : 'delivery_uncertain');
    const consent = await env.deps.db.getAllAsync<{ state: string; remaining_requests: number }>('SELECT state, remaining_requests FROM job_cost_consents ORDER BY rowid');
    assert.equal(consent[0]!.remaining_requests, 2);
    assert.equal(consent[0]!.state, mode === 'success' ? 'granted' : 'delivery_uncertain');
    assert.equal(consent[1]!.remaining_requests, 3, 'waiting task budget was never reserved');
    if (mode === 'success') {
      const meals = await listActiveMeals(env.deps.db);
      assert.equal(meals.filter(m => m.job_state === 'completed').length, 1);
      assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM food_items'))!.n, 1);
    }
    for (const key of [TEST_KEY, NEW_KEY]) assert.ok(!JSON.stringify(getLogEntries()).includes(key));
    assert.deepEqual((await scanForKeyLeak(env.deps))?.hits ?? [], []);
    assert.equal(env.secrets.dump().get(API_KEY_STORAGE_KEY), undefined);
    assert.equal(env.secrets.dump().get(API_KEY_INSTANCE_STORAGE_KEY), undefined);
    assert.equal(env.secrets.dump().get(API_KEY_VERIFIED_STORAGE_KEY), undefined);
  }));
}

test('SEC-01: recreating the SecureStore adapter does not bypass deletion invalidation', async () => withEnv(async env => {
  const { response, sent } = pendingResponse(env);
  const old = confirmKeySetup(env.deps, TEST_KEY, agreed);
  await sent.promise;
  await deleteApiKey({ ...env.deps, keys: createApiKeyStore(env.secrets) });
  response.resolve(okCompletion('synthetic ok'));
  assert.equal((await old).kind, 'superseded');
  await assertDeleted(env);
}));

test('SEC-01: deletion while connectivity check waits prevents even the validation HTTP send', async () => withEnv(async env => {
  const entered = deferred<void>(); const online = deferred<boolean>();
  env.deps.isOnline = () => { entered.resolve(); return online.promise; };
  const old = confirmKeySetup(env.deps, TEST_KEY, agreed);
  await entered.promise;
  await deleteApiKey(env.deps);
  online.resolve(true);
  assert.equal((await old).kind, 'superseded');
  await assertDeleted(env);
  assert.equal(env.calls.length, 0);
}));

test('SEC-01: cancellation while a successful verification waits for the gate prevents committing', async () => withEnv(async env => {
  const { response, sent } = pendingResponse(env);
  const controller = new AbortController();
  const old = confirmKeySetup(env.deps, TEST_KEY, agreed, controller.signal);
  await sent.promise;
  const entered = deferred<void>(); const release = deferred<void>();
  const blocker = withKeyGate(() => { entered.resolve(); return release.promise; });
  await entered.promise;
  response.resolve(okCompletion('synthetic ok'));
  await new Promise<void>(resolve => setImmediate(resolve));
  controller.abort();
  release.resolve(); await blocker;
  assert.equal((await old).kind, 'superseded');
  await assertDeleted(env);
}));

test('SEC-01: partial SecureStore delete failure cannot be undone by a late success', async () => withEnv(async env => {
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const { response, sent } = pendingResponse(env);
  const old = retestSavedKey(env.deps, agreed);
  await sent.promise;
  const deleteItem = env.secrets.deleteItemAsync;
  env.secrets.deleteItemAsync = async name => {
    if (name === API_KEY_VERIFIED_STORAGE_KEY) throw new Error('synthetic partial deletion');
    await deleteItem(name);
  };
  await assert.rejects(deleteApiKey(env.deps), /synthetic partial deletion/);
  response.resolve(okCompletion('synthetic ok'));
  assert.equal((await old).kind, 'superseded');
  assert.equal(await env.deps.keys.load(), null);
  assert.equal(await env.deps.keys.verifiedInstance(), null);
  assert.equal(env.secrets.dump().get(API_KEY_INSTANCE_STORAGE_KEY), 'pending');
  assert.equal(await getKeyPauseReason(env.deps.db), 'unverified');
  env.secrets.deleteItemAsync = deleteItem;
  await deleteApiKey(env.deps);
  await assertDeleted(env);
}));

test('SEC-01: replacement authentication failure preserves the original instance and verified timestamp', async () => withEnv(async env => {
  env.setResponder(async () => okCompletion('synthetic ok'));
  assert.equal((await confirmKeySetup(env.deps, TEST_KEY, agreed)).kind, 'verified');
  const before = new Map(env.secrets.dump());
  env.setResponder(async () => ({ status: 401, body: '{}' }));
  assert.equal((await confirmKeySetup(env.deps, NEW_KEY, agreed)).kind, 'rejected');
  assert.deepEqual(env.secrets.dump(), before);
  assert.equal(await getKeyPauseReason(env.deps.db), null);
  assert.equal(env.calls.length, 2);
}));

for (const operation of ['setup', 'retest'] as const) {
  test(`SEC-01: ${operation} timeout after deletion cannot persist an unverified credential or change pause`, async t => withEnv(async env => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    if (operation === 'retest') await env.deps.keys.save(TEST_KEY);
    const sent = deferred<void>();
    env.setResponder((_call, signal) => { sent.resolve(); return hangUntilAborted(signal); });
    const old = operation === 'setup' ? confirmKeySetup(env.deps, TEST_KEY, agreed) : retestSavedKey(env.deps, agreed);
    await sent.promise;
    await deleteApiKey(env.deps);
    t.mock.timers.tick(30_000);
    assert.equal((await old).kind, 'superseded');
    await assertDeleted(env);
    assert.equal(env.calls.length, 1);
  }));
}

for (const operation of ['setup', 'retest'] as const) {
  test(`SEC-01: queued ${operation} failure commit cannot write after a deletion ahead of it`, async () => withEnv(async env => {
    if (operation === 'retest') await env.deps.keys.save(TEST_KEY);
    const { response, sent } = pendingResponse(env);
    const old = operation === 'setup' ? confirmKeySetup(env.deps, TEST_KEY, agreed) : retestSavedKey(env.deps, agreed);
    await sent.promise;
    const entered = deferred<void>(); const release = deferred<void>();
    const blocker = withKeyGate(() => { entered.resolve(); return release.promise; });
    await entered.promise;
    const deletion = deleteApiKey(env.deps);
    response.resolve({ status: operation === 'setup' ? 500 : 401, body: '{}' });
    await new Promise<void>(resolve => setImmediate(resolve));
    release.resolve(); await blocker; await deletion;
    assert.equal((await old).kind, 'superseded');
    await assertDeleted(env);
  }));
}

test('SEC-01: explicit new Key after old verification settles cannot inherit old task authorizations', async () => withEnv(async env => {
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const originalInstance = await env.deps.keys.verifiedInstance();
  await queue(env, 'old-authorized.jpg');
  const { response, sent } = pendingResponse(env);
  const old = confirmKeySetup(env.deps, TEST_KEY, agreed);
  await sent.promise;
  await deleteApiKey(env.deps);
  response.resolve(okCompletion('synthetic old ok'));
  assert.equal((await old).kind, 'superseded');
  env.setResponder(async () => okCompletion('synthetic new ok'));
  assert.equal((await confirmKeySetup(env.deps, NEW_KEY, agreed)).kind, 'verified');
  assert.notEqual(await env.deps.keys.verifiedInstance(), originalInstance);
  const newStorage = new Map(env.secrets.dump());
  await runPendingJobs(env.deps, { trigger: 'automatic' });
  assert.deepEqual(env.secrets.dump(), newStorage);
  assert.equal(env.calls.length, 2, 'two explicit validation requests; zero recognition requests');
  const consent = await env.deps.db.getFirstAsync<{ key_instance_id: string; remaining_requests: number }>('SELECT key_instance_id, remaining_requests FROM job_cost_consents');
  assert.equal(consent!.key_instance_id, originalInstance);
  assert.equal(consent!.remaining_requests, 3);
  assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_request_attempts'))!.n, 0);
}));

test('SEC-01: deletion while recognition prepares an image prevents sending and budget reservation', async () => withEnv(async env => {
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  await queue(env, 'preparing.jpg');
  const entered = deferred<void>(); const release = deferred<void>();
  env.deps.prepareImage = async () => { entered.resolve(); await release.promise; return { base64: 'QUJDRA==', sha256: '0'.repeat(64), width: 10, height: 10 }; };
  const running = runPendingJobs(env.deps);
  await entered.promise;
  await deleteApiKey(env.deps);
  release.resolve(); await running;
  await assertDeleted(env);
  assert.equal(env.calls.length, 0);
  assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM job_request_attempts'))!.n, 0);
  assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT remaining_requests n FROM job_cost_consents'))!.n, 3);
}));

test('SEC-01: verification beginning while SecureStore deletion is still pending is also invalidated on completion', async () => withEnv(async env => {
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const entered = deferred<void>(); const release = deferred<void>();
  const remove = env.deps.keys.remove;
  env.deps.keys.remove = async () => { entered.resolve(); await release.promise; await remove(); };
  const deletion = deleteApiKey(env.deps);
  await entered.promise;
  const { response, sent } = pendingResponse(env);
  const old = confirmKeySetup(env.deps, NEW_KEY, agreed);
  await sent.promise;
  release.resolve(); await deletion;
  response.resolve(okCompletion('synthetic ok'));
  assert.equal((await old).kind, 'superseded');
  await assertDeleted(env);
}));

test('SEC-01: work started during a failed deletion cannot override the surviving old credential', async () => withEnv(async env => {
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const before = new Map(env.secrets.dump());
  const entered = deferred<void>(); const release = deferred<void>();
  env.deps.keys.remove = async () => { entered.resolve(); await release.promise; throw new Error('synthetic delete failure'); };
  const deletion = deleteApiKey(env.deps);
  const failed = assert.rejects(deletion, /synthetic delete failure/);
  await entered.promise;
  const { response, sent } = pendingResponse(env);
  const old = confirmKeySetup(env.deps, NEW_KEY, agreed);
  await sent.promise;
  response.resolve(okCompletion('synthetic ok'));
  await new Promise<void>(resolve => setImmediate(resolve));
  release.resolve(); await failed;
  assert.equal((await old).kind, 'superseded');
  assert.deepEqual(env.secrets.dump(), before);
  assert.equal(await getKeyPauseReason(env.deps.db), 'unverified');
}));
