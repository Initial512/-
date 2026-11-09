import assert from 'node:assert/strict';
import { test } from 'node:test';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { buildRecordRows } from '../src/features/records/recordsModel.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { migrate } from '../src/infrastructure/persistence/migrations.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('相机和相册时间落库后按原统计日规则分组，旧记录时间及来源保持原样', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const save = async (clientOpId: string, captureSource: 'camera' | 'library', time: { capturedAtUtc: number; captureTzOffsetMin?: number }) =>
      (await submitPhoto(deps, { clientOpId, captureSource, sourceUri: await writeFakePhoto(env.srcDir, `${clientOpId}.jpg`),
        width: 10, height: 10, ...time })).mealId;
    const read = (date: string) => loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), date);
    const ctx = { hasKey: false, keyPaused: false };
    const history = await save('old', 'library', { capturedAtUtc: Date.UTC(2026, 9, 25, 11, 19) });
    const previous = (await read('2026-10-25')).meals.find(meal => meal.id === history);
    assert.ok(previous);
    const capture = { capturedAtUtc: deps.now(), captureTzOffsetMin: deps.tzOffsetMin() };
    env.clock.t += 60_000; // Saving can be delayed after capture or selection.
    const camera = await save('camera', 'camera', capture);
    const exif = await save('exif', 'library', { capturedAtUtc: Date.UTC(2026, 9, 25, 18, 19), captureTzOffsetMin: 540 });
    const imported = await save('imported', 'library', { capturedAtUtc: deps.now(), captureTzOffsetMin: deps.tzOffsetMin() });
    await migrate(deps.db);
    const yesterday = (await read('2026-10-25')).meals;
    const today = (await read('2026-10-26')).meals;
    assert.deepEqual(yesterday.find(meal => meal.id === history), previous);
    assert.deepEqual(buildRecordRows(yesterday, ctx).map(row => [row.id, row.time]), [[history, '19:19'], [exif, '03:19']]);
    assert.deepEqual(buildRecordRows(today, ctx).map(row => [row.id, row.time]), [[camera, '12:30'], [imported, '12:31']]);
    assert.equal(today.find(meal => meal.id === camera)?.captureSource, 'camera');
    assert.equal(today.find(meal => meal.id === imported)?.captureSource, 'library');
  } finally { env.cleanup(); }
});
