import assert from 'node:assert/strict';
import { test } from 'node:test';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { photoCaptureTime } from '../src/domain/time/photoCaptureTime.ts';
import { currentTzOffsetMinutes } from '../src/domain/time/statisticsDate.ts';
import { buildRecordRows } from '../src/features/records/recordsModel.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { migrate } from '../src/infrastructure/persistence/migrations.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('相册优先使用原始拍摄时刻与偏移，缺少偏移使用照片日期的设备本地时区', () => {
  const now = Date.UTC(2026, 9, 26, 4, 30);
  assert.deepEqual(photoCaptureTime(now, 480, { DateTimeOriginal: '2026:10:26 03:19:00', OffsetTimeOriginal: '-05:00' }), {
    capturedAtUtc: now,
    captureTzOffsetMin: 480,
  }, '未来照片时间回退到导入时间');
  assert.deepEqual(photoCaptureTime(now, 480, { DateTimeOriginal: '2026:10:26 03:19:00', OffsetTimeOriginal: '+09:00' }), {
    capturedAtUtc: Date.UTC(2026, 9, 25, 18, 19),
    captureTzOffsetMin: 540,
  });
  const local = new Date(2026, 6, 1, 19, 19, 0);
  assert.deepEqual(photoCaptureTime(now, 480, { DateTimeOriginal: '2026:07:01 19:19:00' }), {
    capturedAtUtc: local.getTime(),
    captureTzOffsetMin: currentTzOffsetMinutes(local),
  });
});

test('相册缺少原始时间或 EXIF 日期、时区无效时使用导入时间', () => {
  const now = Date.UTC(2026, 9, 26, 4, 30);
  for (const exif of [undefined, {}, { DateTimeOriginal: '2026:02:29 19:19:00' },
    { DateTimeOriginal: '2026:10:25 19:19:00', OffsetTimeOriginal: '+08:60' }]) {
    assert.deepEqual(photoCaptureTime(now, 480, exif), { capturedAtUtc: now, captureTzOffsetMin: 480 });
  }
});

test('相机和相册时间落库后按原统计日规则分组，旧记录时间及来源保持原样', async () => {
  const env = await makeEnv();
  try {
    const { deps } = env;
    const save = async (clientOpId: string, captureSource: 'camera' | 'library', time: Partial<ReturnType<typeof photoCaptureTime>>) =>
      (await submitPhoto(deps, { clientOpId, captureSource, sourceUri: await writeFakePhoto(env.srcDir, `${clientOpId}.jpg`),
        width: 10, height: 10, ...time })).mealId;
    const read = (date: string) => loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), date);
    const ctx = { hasKey: false, keyPaused: false };
    const history = await save('old', 'library', { capturedAtUtc: Date.UTC(2026, 9, 25, 11, 19) });
    const previous = (await read('2026-10-25')).meals.find(meal => meal.id === history);
    assert.ok(previous);
    const capture = photoCaptureTime(deps.now(), deps.tzOffsetMin());
    env.clock.t += 60_000; // Saving can be delayed after capture or selection.
    const camera = await save('camera', 'camera', capture);
    const exif = await save('exif', 'library', photoCaptureTime(deps.now(), deps.tzOffsetMin(), {
      DateTimeOriginal: '2026:10:26 03:19:00', OffsetTimeOriginal: '+09:00',
    }));
    const imported = await save('imported', 'library', photoCaptureTime(deps.now(), deps.tzOffsetMin()));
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
