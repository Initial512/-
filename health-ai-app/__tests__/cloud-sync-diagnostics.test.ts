import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { createAccountHttp } from '../src/application/accounts/api.ts';
import { CloudSyncController, HEALTH_SYNC_CONSENT_VERSION } from '../src/application/cloudSync.ts';
import { initializeSyncState, saveWeightEntry } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { makeTempDir, openNodeDb } from './helpers/nodeAdapters.ts';

const secret = 'syntheticprivatedata';
const owner = { ownerUserId: 'synthetic-owner', datasetId: 'synthetic-dataset', deviceId: 'synthetic-device' };

async function fixture(respond: (route: string, request: RequestInit) => Promise<Response>) {
  const tmp = makeTempDir('sync-diagnostic-');
  const opened = await openNodeDb(join(tmp.dir, 'test.sqlite'));
  await initializeSyncState(opened.db, owner, 1);
  await opened.db.runAsync('UPDATE sync_state SET privacy_version=?,generation=1,bootstrap_complete=1 WHERE id=1', [HEALTH_SYNC_CONSENT_VERSION]);
  const transport = createAccountHttp('https://synthetic.invalid', async (input, request) => respond(new URL(String(input)).pathname, request!));
  const captures: string[][] = [];
  const controller = new CloudSyncController({ ...owner, db: opened.db, newId: randomUUID, ownerCurrent: () => true,
    accountScopedConsent: true, deferAutomaticStart: true, diagnosticSink: lines => captures.push(lines),
    authorized: (path, body, method, observeHttp) => observeHttp
      ? transport.requestWithHttpStatus!(path, body, secret, method, observeHttp) : transport.request(path, body, secret, method),
  });
  return { ...opened, captures, controller, async close() { await controller.close(); opened.close(); tmp.cleanup(); } };
}

test('one manual tap can join an existing flight and emits queue counts and observed HTTP status exactly once', async () => {
  const entered = Promise.withResolvers<void>();
  const consent = Promise.withResolvers<void>();
  const calls: string[] = [];
  const { db, controller, captures, close } = await fixture(async (route, request) => {
    calls.push(route);
    if (route.endsWith('/consent')) {
      entered.resolve();
      await consent.promise;
      return Response.json({ enabled: true, photo_receipt: randomUUID() }, { status: 201 });
    }
    if (route.endsWith('/push')) {
      const { operations } = JSON.parse(String(request.body));
      return Response.json({ generation: 1, results: operations.map((operation: object) => ({ ...operation, status: 'accepted', revision: 1 })) });
    }
    assert.equal(route, '/v1/sync/pull');
    return Response.json({ generation: 1, changes: [], next_cursor: 0, has_more: false });
  });
  try {
    await saveWeightEntry(db, { id: secret, measuredAt: 1, weightKg: 70, now: 1 });
    await db.runAsync("UPDATE sync_outbox SET state='isolated',last_error=?,payload_json=?,created_at=1", [secret, JSON.stringify({ private: secret })]);
    await saveWeightEntry(db, { id: 'second-weight', measuredAt: 2, weightKg: 71, now: 2 });
    const auto = controller.runNow();
    await entered.promise;
    assert.equal(captures.length, 0);
    const manual = controller.runNow('manual');
    assert.equal(manual, auto);
    consent.resolve();
    await manual;
    assert.deepEqual(calls, ['/v1/sync/consent', '/v1/sync/push', '/v1/sync/pull']);
    assert.equal(captures.length, 1);
    assert.ok(captures[0]?.every(line => !line.includes(secret) && !line.includes('second-weight') && !line.includes(owner.ownerUserId)));
    const records = captures[0]!.map(line => JSON.parse(line));
    for (const [point, pending] of [['before', 1], ['after', 0]]) {
      const snapshot = records.find(row => row.point === point && 'persisted' in row);
      assert.deepEqual([snapshot.pending, snapshot.isolated, snapshot.failed], [pending, 1, 1]);
    }
    assert.ok(records.some(row => row.state === 'isolated' && row.lastError === 'other' && row.beforeUpgrade === 1));
    assert.deepEqual(records.filter(row => 'http' in row), [{ stage: 'consent', http: 201 }, { stage: 'push', http: 200 }, { stage: 'pull', http: 200 }]);
    for (const stage of ['push_apply', 'pull_apply', 'status_finish']) assert.ok(records.some(row => row.stage === stage && row.outcome === 'ok'));
    assert.equal((await controller.getStatus()).phase, 'error');
    await controller.runNow('manual');
    assert.equal(captures.length, 1);
  } finally { consent.resolve(); await close(); }
});

test('diagnosis retains safe local failure categories without raw error messages or ledger contents', async () => {
  const { db, controller, captures, close } = await fixture(async route => {
    assert.equal(route, '/v1/sync/consent');
    return Response.json({ enabled: true, photo_receipt: randomUUID() });
  });
  try {
    await saveWeightEntry(db, { id: secret, measuredAt: 1, weightKg: 70, now: 1 });
    await db.runAsync('UPDATE sync_outbox SET payload_json=?', [secret]);
    await controller.runNow('manual');
    const raw = captures[0]!.join('\n');
    assert.ok(!raw.includes(secret));
    const records = captures[0]!.map(line => JSON.parse(line));
    assert.ok(records.some(row => row.stage === 'push' && row.type === 'invalid_json'));
    assert.ok(records.some(row => row.stage === 'status_failure' && row.outcome === 'ok'));
    assert.ok(records.some(row => row.point === 'after' && row.state === 'pending' && row.payload === 'invalid'));
    assert.equal((await controller.getStatus()).lastError, 'local_error');
  } finally { await close(); }
});
