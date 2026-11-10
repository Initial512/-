import test from 'node:test';
import assert from 'node:assert/strict';

import { deleteMeal, deferredStartupMaintenance } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { getLogEntries } from '../src/infrastructure/logging/logger.ts';
import { purgeDeletedMealRemnants } from '../src/infrastructure/persistence/retention.ts';
import { removePhotoFile } from '../src/infrastructure/photos/photoStore.ts';
import { thumbRelativePath } from '../src/domain/photos/photoPaths.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

type Env = Awaited<ReturnType<typeof makeEnv>>;

async function meal(env: Env, name: string) {
  const result = await submitPhoto(env.deps, { clientOpId: name, sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'camera', width: 1, height: 1 });
  const photo = (await env.deps.db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE meal_id=?', [result.mealId]))!;
  return { id: result.mealId, main: photo.relative_path, thumbnail: thumbRelativePath(photo.relative_path) };
}

for (const failed of ['none', 'main', 'thumbnail', 'both'] as const) test(`删餐独立等待并统计文件结果 ${failed}`, async () => {
  const env = await makeEnv();
  try {
    const p = await meal(env, `delete-${failed}.jpg`);
    const remove = env.deps.files.remove;
    const attempted: string[] = [];
    let release!: () => void; let entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    env.deps.files.remove = async path => {
      attempted.push(path);
      if (path === p.thumbnail) { entered(); await gate; }
      if ((path === p.main && (failed === 'main' || failed === 'both')) ||
          (path === p.thumbnail && (failed === 'thumbnail' || failed === 'both'))) throw new Error('file:///private/sensitive.jpg');
      await remove(path);
    };
    let completed = false;
    const deletion = deleteMeal(env.deps, p.id).then(result => { completed = true; return result; });
    try {
      await waiting;
      assert.equal(completed, false);
    } finally { release(); }
    const result = await deletion;
    assert.deepEqual(result, [{ main: failed === 'main' || failed === 'both' ? 'failed' : 'deleted',
      thumbnail: failed === 'thumbnail' || failed === 'both' ? 'failed' : 'deleted' }]);
    assert.ok(attempted.includes(p.main)); assert.ok(attempted.includes(p.thumbnail));
    assert.equal(await env.deps.files.exists(p.main), failed === 'main' || failed === 'both');
    assert.equal(await env.deps.files.exists(p.thumbnail), failed === 'thumbnail' || failed === 'both');
    const row = await env.deps.db.getFirstAsync<{ deleted_at: number | null; status: string }>(
      'SELECT m.deleted_at,p.status FROM meals m JOIN meal_photos p ON p.meal_id=m.id WHERE m.id=?', [p.id]);
    assert.notEqual(row?.deleted_at, null); assert.equal(row?.status, 'deleted');
    assert.ok(!JSON.stringify(getLogEntries()).includes('file:///private/sensitive.jpg'));
    if (failed !== 'none') {
      const entry = getLogEntries().filter(e => e.event === 'meal.photo_cleanup_failed').at(-1);
      assert.ok(entry);
      assert.deepEqual(JSON.parse(entry.detail!), { mealId: p.id, mainFailed: Number(failed === 'main' || failed === 'both'),
        thumbnailFailed: Number(failed === 'thumbnail' || failed === 'both') });
    }
  } finally { env.cleanup(); }
});

test('清理失败在后续扫描恢复，实际计数、临时文件和有效照片均正确', async () => {
  const env = await makeEnv();
  try {
    const removed = await meal(env, 'scan-deleted.jpg');
    const live = await meal(env, 'scan-live.jpg');
    const source = await writeFakePhoto(env.srcDir, 'orphan-source.jpg');
    await env.deps.files.copyIn(source, 'photos/tmp/orphan.jpg');
    const remove = env.deps.files.remove;
    env.deps.files.remove = async path => {
      if (path === removed.main || path === 'photos/tmp/orphan.jpg') throw new Error('file:///secret/private.jpg');
      await remove(path);
    };
    assert.equal((await deleteMeal(env.deps, removed.id))[0]?.main, 'failed');
    const first = await deferredStartupMaintenance(env.deps);
    assert.deepEqual(first, { purged: 0, orphansRemoved: 0, orphansFailed: 2 });
    assert.equal(await env.deps.files.exists(removed.main), true);
    assert.equal(await env.deps.files.exists('photos/tmp/orphan.jpg'), true);
    assert.equal(await env.deps.files.exists(live.main), true);
    assert.equal(await env.deps.files.exists(live.thumbnail), true);
    assert.ok(!JSON.stringify(getLogEntries()).includes('file:///secret/private.jpg'));
    env.deps.files.remove = remove;
    assert.deepEqual(await deferredStartupMaintenance(env.deps), { purged: 0, orphansRemoved: 2, orphansFailed: 0 });
    assert.deepEqual(await deferredStartupMaintenance(env.deps), { purged: 0, orphansRemoved: 0, orphansFailed: 0 });
  } finally { env.cleanup(); }
});

test('C1 删除照片行后仍能通过文件扫描恢复两张孤儿文件', async () => {
  const env = await makeEnv();
  try {
    const p = await meal(env, 'purged.jpg');
    const remove = env.deps.files.remove;
    env.deps.files.remove = async () => { throw new Error('injected'); };
    assert.deepEqual(await deleteMeal(env.deps, p.id), [{ main: 'failed', thumbnail: 'failed' }]);
    assert.equal((await purgeDeletedMealRemnants(env.deps.db, env.clock.t + 25 * 3600_000, { intervalMs: 0 })).purged, 1);
    assert.equal(await env.deps.db.getFirstAsync('SELECT id FROM meal_photos WHERE meal_id=?', [p.id]), null);
    env.deps.files.remove = remove;
    assert.deepEqual(await deferredStartupMaintenance(env.deps), { purged: 0, orphansRemoved: 2, orphansFailed: 0 });
    assert.equal(await env.deps.files.exists(p.main), false); assert.equal(await env.deps.files.exists(p.thumbnail), false);
  } finally { env.cleanup(); }
});

test('未入库的照片写入完成后孤儿扫描才执行', async () => {
  const env = await makeEnv();
  try {
    const input = { clientOpId: 'concurrent', sourceUri: await writeFakePhoto(env.srcDir, 'concurrent.jpg'),
      captureSource: 'camera' as const, width: 1, height: 1 };
    let release!: () => void; let entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const compress = env.deps.files.compressPhoto;
    env.deps.files.compressPhoto = async (from, main, thumb) => { await compress(from, main, thumb); entered(); await gate; };
    const writing = submitPhoto(env.deps, input);
    await waiting;
    let scanned = false;
    const maintenance = deferredStartupMaintenance(env.deps).then(result => { scanned = true; return result; });
    try { await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(scanned, false); } finally { release(); }
    const saved = await writing;
    assert.equal((await maintenance).orphansRemoved, 0);
    const row = (await env.deps.db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE meal_id=?', [saved.mealId]))!;
    assert.equal(await env.deps.files.exists(row.relative_path), true);
    assert.equal(await env.deps.files.exists(thumbRelativePath(row.relative_path)), true);
  } finally { env.cleanup(); }
});

test('已不存在的文件视为完成，删除后仍存在的文件计为失败', async () => {
  const env = await makeEnv();
  try {
    const p = await meal(env, 'missing-and-noop.jpg');
    await env.deps.files.remove(p.main);
    const remove = env.deps.files.remove;
    env.deps.files.remove = async path => { if (path !== p.thumbnail) await remove(path); };
    assert.deepEqual(await deleteMeal(env.deps, p.id), [{ main: 'already_missing', thumbnail: 'failed' }]);
    assert.equal(await env.deps.files.exists(p.thumbnail), true);
  } finally { env.cleanup(); }
});

test('有效餐食主图引用与已删除餐食缩略图路径重合时不删除文件', async () => {
  const env = await makeEnv();
  try {
    const p = await meal(env, 'referenced-deleted.jpg');
    const live = await meal(env, 'referenced-live.jpg');
    // Structural legacy-path fixture: the two database main paths remain distinct.
    await env.deps.db.runAsync('UPDATE meal_photos SET relative_path=? WHERE meal_id=?', [p.thumbnail, live.id]);
    assert.deepEqual(await deleteMeal(env.deps, p.id), [{ main: 'deleted', thumbnail: 'referenced' }]);
    assert.equal(await env.deps.files.exists(p.thumbnail), true);
    await deferredStartupMaintenance(env.deps);
    assert.equal(await env.deps.files.exists(p.thumbnail), true);
  } finally { env.cleanup(); }
});

test('并发清理同一文件只计一次实际删除', async () => {
  const env = await makeEnv();
  try {
    const p = await meal(env, 'same-file.jpg');
    const results = await Promise.all([removePhotoFile(env.deps.files, p.main), removePhotoFile(env.deps.files, p.main)]);
    assert.deepEqual(results, ['deleted', 'already_missing']);
  } finally { env.cleanup(); }
});
