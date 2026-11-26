import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { clearAllData, resumeDataClear } from '../src/application/clearData.ts';
import { isMaintenanceActive, setCleanupPending } from '../src/infrastructure/maintenanceLock.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';
import { initializeSyncState } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { GENERATION_CLEANUP_PENDING } from '../src/infrastructure/persistence/businessDataCleanup.ts';

const phase = '{"phase":"scan_pending_v1"}';
async function setup() {
  const e = await makeEnv();
  await submitPhoto(e.deps, { clientOpId: 'clear-scan', sourceUri: await writeFakePhoto(e.srcDir, 'synthetic.jpg'), captureSource: 'camera', width: 1, height: 1 });
  return e;
}
async function progress(e: Awaited<ReturnType<typeof makeEnv>>) {
  return e.deps.db.getFirstAsync<{ paths_json: string; completed: number }>('SELECT paths_json,completed FROM data_clear_progress WHERE id=1');
}
for (const [reset, expected] of [[1, 2], [GENERATION_CLEANUP_PENDING, 0]] as const) {
  test(`cold start finishes local reset ${reset} before background sync`, async () => {
    const e = await setup();
    try {
      await initializeSyncState(e.deps.db, { ownerUserId: 'owner', datasetId: 'dataset', deviceId: 'device' }, e.clock.t);
      await e.deps.db.runAsync('UPDATE sync_state SET generation=7,reset_pending=?,reset_operation_id=?', [reset, 'pending-operation']);
      assert.equal(await progress(e), null);
      assert.equal(await resumeDataClear(e.deps), true);
      assert.deepEqual(await e.deps.db.getAllAsync('SELECT id FROM meals'), []);
      assert.deepEqual(await e.deps.files.listAllPhotos(), []);
      assert.deepEqual({ ...await e.deps.db.getFirstAsync<Record<string, unknown>>('SELECT generation,reset_pending,reset_operation_id FROM sync_state') },
        { generation: reset === 1 ? 7 : 0, reset_pending: expected, reset_operation_id: reset === 1 ? 'pending-operation' : null });
    } finally { setCleanupPending(false); e.cleanup(); }
  });
}
for (const fault of ['EACCES', 'EIO']) test(`clear scan ${fault} cannot commit empty success; restart rescans then clears`, async () => {
  const e = await setup();
  try {
    const list = e.deps.files.listAllPhotos;
    const before = await e.deps.db.getAllAsync('SELECT * FROM meals');
    const photos = await list();
    e.deps.files.listAllPhotos = async () => { throw new Error(fault); };
    await assert.rejects(clearAllData(e.deps), new RegExp(fault));
    assert.deepEqual({ ...await progress(e) }, { paths_json: phase, completed: 0 });
    assert.equal(isMaintenanceActive(), true);
    assert.deepEqual(await e.deps.db.getAllAsync('SELECT * FROM meals'), before);
    await assert.rejects(resumeDataClear(e.deps), new RegExp(fault));
    assert.equal((await progress(e))?.completed, 0);
    for (const p of photos) assert.equal(await e.deps.files.exists(p), true);
    e.deps.files.listAllPhotos = list;
    assert.equal(await resumeDataClear({ ...e.deps, files: { ...e.deps.files } }), true);
    assert.deepEqual(await list(), []);
    assert.deepEqual(await e.deps.db.getAllAsync('SELECT * FROM meals'), []);
    assert.equal((await progress(e))?.completed, 1);
    assert.equal(isMaintenanceActive(), false);
  } finally { e.cleanup(); }
});
test('clear intent is durable before enumeration begins; interrupted scan resumes', async () => {
  const e = await setup();
  try {
    const list = e.deps.files.listAllPhotos;
    e.deps.files.listAllPhotos = async () => {
      assert.deepEqual({ ...await progress(e) }, { paths_json: phase, completed: 0 });
      throw new Error('interrupted before manifest');
    };
    await assert.rejects(clearAllData(e.deps), /interrupted/);
    e.deps.files.listAllPhotos = list;
    await resumeDataClear(e.deps);
    assert.deepEqual(await list(), []);
  } finally { e.cleanup(); }
});
test('genuinely absent photo directory completes an empty clear and repeats safely', async () => {
  const e = await makeEnv();
  try {
    await clearAllData(e.deps);
    assert.deepEqual({ ...await progress(e) }, { paths_json: '[]', completed: 1 });
    assert.equal(await resumeDataClear(e.deps), true);
    await clearAllData(e.deps);
    assert.equal((await progress(e))?.completed, 1);
  } finally { e.cleanup(); }
});
test('resumed scan database failure retains pending intent without deleting rows or files', async () => {
  const e = await setup();
  try {
    const list = e.deps.files.listAllPhotos;
    e.deps.files.listAllPhotos = async () => { throw new Error('EACCES'); };
    await assert.rejects(clearAllData(e.deps), /EACCES/);
    e.deps.files.listAllPhotos = list;
    const tx = e.deps.db.transaction; const before = await e.deps.db.getAllAsync('SELECT * FROM meals');
    e.deps.db.transaction = async () => { throw new Error('DB unavailable'); };
    await assert.rejects(resumeDataClear(e.deps), /DB unavailable/);
    assert.deepEqual(await e.deps.db.getAllAsync('SELECT * FROM meals'), before);
    assert.equal((await progress(e))?.paths_json, phase);
    assert.equal((await progress(e))?.completed, 0);
    assert.ok((await list()).length > 0);
    e.deps.db.transaction = tx;
    await resumeDataClear(e.deps);
    assert.deepEqual(await list(), []);
  } finally { e.cleanup(); }
});
test('after pending scan commits manifest, file retry never replays database deletion', async () => {
  const e = await setup();
  try {
    const list = e.deps.files.listAllPhotos; const remove = e.deps.files.remove;
    e.deps.files.listAllPhotos = async () => { throw new Error('EIO'); };
    await assert.rejects(clearAllData(e.deps), /EIO/);
    e.deps.files.listAllPhotos = list;
    e.deps.files.remove = async () => { throw new Error('delete failed'); };
    await assert.rejects(resumeDataClear(e.deps), /照片清理待重试/);
    assert.ok(Array.isArray(JSON.parse((await progress(e))!.paths_json)));
    assert.equal((await progress(e))?.completed, 0);
    await e.deps.db.runAsync("INSERT INTO app_settings VALUES('sentinel','keep')");
    e.deps.db.transaction = async () => { throw new Error('database deletion replayed'); };
    e.deps.files.remove = remove;
    await resumeDataClear(e.deps);
    assert.ok(await e.deps.db.getFirstAsync("SELECT * FROM app_settings WHERE key='sentinel'"));
    assert.deepEqual(await list(), []);
  } finally { e.cleanup(); }
});
test('previous completed clear cannot hide a new inaccessible scan request', async () => {
  const e = await makeEnv();
  try {
    await clearAllData(e.deps);
    const sourceUri = await writeFakePhoto(e.srcDir, 'new-synthetic.jpg');
    await submitPhoto(e.deps, { clientOpId: 'after-clear', sourceUri, captureSource: 'camera', width: 1, height: 1 });
    const list = e.deps.files.listAllPhotos;
    e.deps.files.listAllPhotos = async () => { throw new Error('EACCES'); };
    await assert.rejects(clearAllData(e.deps), /EACCES/);
    assert.equal((await progress(e))?.completed, 0);
    e.deps.files.listAllPhotos = list;
    await resumeDataClear(e.deps);
    assert.deepEqual(await list(), []);
  } finally { e.cleanup(); }
});

test('masked per-file absence cannot mark success while a complete rescan still finds photos', async () => {
  const e = await setup();
  try {
    const exists = e.deps.files.exists;
    e.deps.files.exists = async () => false;
    await assert.rejects(clearAllData(e.deps), /照片清理待重试/);
    assert.equal((await progress(e))?.completed, 0);
    assert.ok(JSON.parse((await progress(e))!.paths_json).length > 0);
    e.deps.files.exists = exists;
    await resumeDataClear(e.deps);
    assert.deepEqual(await e.deps.files.listAllPhotos(), []);
    assert.equal((await progress(e))?.completed, 1);
  } finally { e.cleanup(); }
});
test('post-delete scan access failure remains pending; restored access must be verified before complete', async () => {
  const e = await setup();
  try {
    const list = e.deps.files.listAllPhotos; let n = 0;
    e.deps.files.listAllPhotos = async () => { if (++n > 1) throw new Error('EACCES after delete'); return list(); };
    await assert.rejects(clearAllData(e.deps), /照片清理待重试/);
    assert.equal((await progress(e))?.completed, 0);
    await assert.rejects(resumeDataClear(e.deps), /照片清理待重试/);
    assert.equal((await progress(e))?.completed, 0);
    e.deps.files.listAllPhotos = list;
    await resumeDataClear(e.deps);
    assert.deepEqual(await list(), []);
    assert.equal((await progress(e))?.completed, 1);
  } finally { e.cleanup(); }
});

test('lost commit acknowledgement cannot erase committed deletion manifest or permit database replay', async () => {
  const e = await setup();
  try {
    const tx = e.deps.db.transaction;
    e.deps.db.transaction = async work => { await tx(work); throw new Error('commit acknowledgement lost'); };
    await assert.rejects(clearAllData(e.deps), /acknowledgement lost/);
    assert.equal((await progress(e))?.completed, 0);
    assert.ok(Array.isArray(JSON.parse((await progress(e))!.paths_json)));
    assert.equal(isMaintenanceActive(), true);
    assert.deepEqual(await e.deps.db.getAllAsync('SELECT * FROM meals'), []);
    await e.deps.db.runAsync("INSERT INTO app_settings VALUES('sentinel','keep')");
    e.deps.db.transaction = async () => { throw new Error('database deletion replayed'); };
    await resumeDataClear(e.deps);
    assert.ok(await e.deps.db.getFirstAsync("SELECT * FROM app_settings WHERE key='sentinel'"));
    assert.deepEqual(await e.deps.files.listAllPhotos(), []);
  } finally { e.cleanup(); }
});

const isIntent = (sql: string, args?: readonly unknown[]) => sql.startsWith('INSERT OR REPLACE INTO data_clear_progress') && args?.[0] === phase;
for (const priorCompleted of [false, true]) for (const committed of [false, true]) test(`intent write failure fences correctly: priorCompleted=${priorCompleted}, committed=${committed}`, async () => {
  const e = await makeEnv();
  try {
    if (priorCompleted) await clearAllData(e.deps);
    const sourceUri = await writeFakePhoto(e.srcDir, 'intent.jpg');
    const input = { sourceUri, captureSource: 'camera' as const, width: 1, height: 1 };
    await submitPhoto(e.deps, { ...input, clientOpId: 'old' });
    const run = e.deps.db.runAsync;
    e.deps.db.runAsync = async (sql, args) => {
      if (isIntent(sql, args)) { if (committed) await run(sql, args); throw new Error('intent acknowledgement failed'); }
      return run(sql, args);
    };
    await assert.rejects(clearAllData(e.deps), /acknowledgement failed/);
    e.deps.db.runAsync = run;
    assert.equal(isMaintenanceActive(), committed);
    if (committed) {
      await assert.rejects(submitPhoto(e.deps, { ...input, clientOpId: 'must-block' }), /正在清除/);
      assert.equal((await e.deps.db.getAllAsync('SELECT id FROM meals')).length, 1);
      await resumeDataClear(e.deps);
      assert.deepEqual(await e.deps.db.getAllAsync('SELECT id FROM meals'), []);
    } else {
      await submitPhoto(e.deps, { ...input, clientOpId: 'after-uncommitted-failure' });
      await resumeDataClear(e.deps);
      assert.equal((await e.deps.db.getAllAsync('SELECT id FROM meals')).length, 2);
    }
    assert.equal(isMaintenanceActive(), false);
    const newMeal = await submitPhoto(e.deps, { ...input, clientOpId: 'after-recovery' });
    await resumeDataClear(e.deps);
    assert.ok(await e.deps.db.getFirstAsync('SELECT id FROM meals WHERE id=?', [newMeal.mealId]));
  } finally { e.cleanup(); }
});
for (const committed of [false, true]) test(`unreadable intent outcome remains fenced then resolves without permanent lock: ${committed}`, async () => {
  const e = await setup();
  try {
    const run = e.deps.db.runAsync; const get = e.deps.db.getFirstAsync; let failed = false;
    e.deps.db.runAsync = async (sql, args) => {
      if (isIntent(sql, args)) { if (committed) await run(sql, args); failed = true; throw new Error('unknown intent outcome'); }
      return run(sql, args);
    };
    e.deps.db.getFirstAsync = async (sql, args) => { if (failed) throw new Error('state read unavailable'); return get(sql, args); };
    await assert.rejects(clearAllData(e.deps), /unknown intent outcome/);
    assert.equal(isMaintenanceActive(), true);
    await assert.rejects(resumeDataClear(e.deps), /state read unavailable/);
    await assert.rejects(submitPhoto(e.deps, { clientOpId: 'blocked-unknown', sourceUri: await writeFakePhoto(e.srcDir, 'blocked.jpg'), captureSource: 'camera', width: 1, height: 1 }), /正在清除/);
    e.deps.db.runAsync = run; e.deps.db.getFirstAsync = get;
    await resumeDataClear(e.deps);
    assert.equal(isMaintenanceActive(), false);
    assert.equal((await e.deps.db.getAllAsync('SELECT id FROM meals')).length, committed ? 0 : 1);
  } finally { e.cleanup(); }
});
for (const committed of [false, true]) test(`real process reopen resolves initial intent write outcome: ${committed}`, async () => {
  const e = await setup();
  try {
    const run = e.deps.db.runAsync;
    e.deps.db.runAsync = async (sql, args) => {
      if (isIntent(sql, args)) { if (committed) await run(sql, args); throw new Error('initial intent failed'); }
      return run(sql, args);
    };
    await assert.rejects(clearAllData(e.deps), /initial intent failed/);
    e.nodeDb.close();
    const script = `
      const {openNodeDb,nodeFileOps}=await import(${JSON.stringify(new URL('./helpers/nodeAdapters.ts', import.meta.url).href)});
      const {resumeDataClear}=await import(${JSON.stringify(new URL('../src/application/clearData.ts', import.meta.url).href)});
      const {isMaintenanceActive}=await import(${JSON.stringify(new URL('../src/infrastructure/maintenanceLock.ts', import.meta.url).href)});
      const db=await openNodeDb(${JSON.stringify(e.dbPath)});
      try { const pending=resumeDataClear({db:db.db,files:nodeFileOps(${JSON.stringify(e.root)}),now:()=>Date.now()});
        const fenced=isMaintenanceActive();const result=await pending;
        console.log(JSON.stringify({fenced,result,locked:isMaintenanceActive(),meals:(await db.db.getAllAsync('SELECT id FROM meals')).length,progress:await db.db.getFirstAsync('SELECT completed FROM data_clear_progress')}));
      } finally {db.close();}`;
    const result = JSON.parse(execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], { encoding: 'utf8' }));
    assert.equal(result.fenced, true); assert.equal(result.locked, false);
    assert.equal(result.meals, committed ? 0 : 1);
    assert.equal(result.progress?.completed ?? null, committed ? 1 : null);
  } finally { setCleanupPending(false); e.cleanup(); }
});

test('initial progress read failure is fenced until a successful recovery confirms no intent', async () => {
  const e = await setup();
  try {
    const get = e.deps.db.getFirstAsync;
    e.deps.db.getFirstAsync = async () => { throw new Error('progress unavailable'); };
    await assert.rejects(clearAllData(e.deps), /progress unavailable/);
    assert.equal(isMaintenanceActive(), true);
    e.deps.db.getFirstAsync = get;
    assert.equal(await resumeDataClear(e.deps), false);
    assert.equal(isMaintenanceActive(), false);
    assert.equal((await e.deps.db.getAllAsync('SELECT id FROM meals')).length, 1);
  } finally { e.cleanup(); }
});
