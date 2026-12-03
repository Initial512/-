import { authorizeJobs } from '../src/infrastructure/persistence/mealRepository.ts';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import * as appendRepository from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import * as dashboardRepository from '../src/infrastructure/persistence/dashboardRepository.ts';
import * as mealRepository from '../src/infrastructure/persistence/mealRepository.ts';
import * as replaceRepository from '../src/infrastructure/persistence/replacePhotoRepository.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { createMealDetailReader } from '../src/application/mealDetail.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let env: TestEnv;
let mealId: string;

beforeEach(async () => {
  env = await makeEnv();
  mealId = (await submitPhoto(env.deps, {
    clientOpId: 'detail-reader', sourceUri: await writeFakePhoto(env.srcDir, 'detail-reader.jpg'),
    captureSource: 'camera', width: 10, height: 10,
  })).mealId;
});

afterEach(() => {
  env.cleanup();
  jest.restoreAllMocks();
});

function makeReader(verifiedKeyInstance: () => Promise<string | null> = async () => null) {
  return createMealDetailReader({ db: env.deps.db, now: env.deps.now, tzOffsetMin: env.deps.tzOffsetMin, verifiedKeyInstance });
}

test('正常读取：主记录、当日餐食与照片来自真实 SQLite', async () => {
  const view = await makeReader().read(mealId);
  expect(view.record?.meal_id).toBe(mealId);
  expect(view.meal?.id).toBe(mealId);
  expect(view.photoCount).toBe(1);
  expect(view.photos[0]?.relative_path).toMatch(/\.jpg$/);
  expect(view.pendingAppend).toBeNull();
  expect(view.replacement).toBeNull();
  expect(view.consentMatches).toBe(false);
  expect(view.degraded).toBe(false);
});

test('主记录读取失败直接抛出，不执行附加读取', async () => {
  jest.spyOn(mealRepository, 'findMealRecord').mockRejectedValueOnce(new Error('record failed'));
  const dashboard = jest.spyOn(dashboardRepository, 'loadDashboardMeal');
  await expect(makeReader().read(mealId)).rejects.toThrow('record failed');
  expect(dashboard).not.toHaveBeenCalled();
});

test('照片数量用同一份列表，列表失败时保留独立计数回退', async () => {
  // 首张照片的任务仍在排队时不允许加照片；先落成终态，再用应用用例追加第二张。
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [mealId]);
  await appendMealPhoto(env.deps, {
    mealId, clientOpId: 'detail-reader-append', sourceUri: await writeFakePhoto(env.srcDir, 'detail-reader-append.jpg'),
    captureSource: 'library', width: 10, height: 10,
  });
  const count = jest.spyOn(mealRepository, 'countMealPhotos');
  const view = await makeReader().read(mealId);
  expect(view.photoCount).toBe(2);
  expect(view.photos).toHaveLength(2);
  expect(view.degraded).toBe(false);
  expect(count).not.toHaveBeenCalled();

  const photos = jest.spyOn(appendRepository, 'listMealPhotos');
  photos.mockRejectedValueOnce(new Error('photos failed'));
  const fallback = await makeReader().read(mealId);
  expect(fallback).toEqual(expect.objectContaining({ photoCount: 2, photos: [], degraded: true }));
  expect(count).toHaveBeenCalledTimes(1);

  photos.mockRejectedValueOnce(new Error('photos failed'));
  count.mockRejectedValueOnce(new Error('count failed'));
  expect(await makeReader().read(mealId)).toEqual(expect.objectContaining({ photoCount: 1, photos: [], degraded: true }));
});

test('照片列表读取失败：photos 回退为空数组，其余字段保留', async () => {
  jest.spyOn(appendRepository, 'listMealPhotos').mockRejectedValueOnce(new Error('photos failed'));
  const view = await makeReader().read(mealId);
  expect(view.photos).toEqual([]);
  expect(view.degraded).toBe(true);
  expect(view.photoCount).toBe(1);
  expect(view.record?.meal_id).toBe(mealId);
});

test('追加任务读取失败：pendingAppend 回退为 null，不中断详情', async () => {
  jest.spyOn(appendRepository, 'pendingAppend').mockRejectedValueOnce(new Error('append failed'));
  const view = await makeReader().read(mealId);
  expect(view.pendingAppend).toBeNull();
  expect(view.degraded).toBe(true);
  expect(view.record?.meal_id).toBe(mealId);
  expect(view.meal?.id).toBe(mealId);
});

test('替换任务读取失败：replacement 回退为 null，不中断详情', async () => {
  jest.spyOn(replaceRepository, 'pendingReplace').mockRejectedValueOnce(new Error('replace failed'));
  const view = await makeReader().read(mealId);
  expect(view.replacement).toBeNull();
  expect(view.degraded).toBe(true);
  expect(view.record?.meal_id).toBe(mealId);
});

test('看板读取失败：只丢 meal，主记录与照片保留并标记降级', async () => {
  jest.spyOn(dashboardRepository, 'loadDashboardMeal').mockRejectedValueOnce(new Error('dashboard failed'));
  const view = await makeReader().read(mealId);
  expect(view.meal).toBeNull();
  expect(view.record?.meal_id).toBe(mealId);
  expect(view.photos).toHaveLength(1);
  expect(view.degraded).toBe(true);
});

test('Key 实例与餐食记录一致时 consentMatches 为真，不一致为假', async () => {
  env.enableAi();
  const instance = (await env.deps.visionGateway?.identity())!;
  const consented = await submitPhoto(env.deps, {
    clientOpId: 'detail-reader-consent', sourceUri: await writeFakePhoto(env.srcDir, 'detail-reader-consent.jpg'),
    captureSource: 'camera', width: 10, height: 10,
  });
  await authorizeJobs(env.deps.db, [consented.jobId!], instance, env.clock.t, 'manual');
  const consentedMeal = consented.mealId;

  const matching = await makeReader(async () => instance).read(consentedMeal);
  expect(matching.consentMatches).toBe(true);
  expect(matching.degraded).toBe(false);

  const mismatching = await makeReader(async () => 'another-key-instance').read(consentedMeal);
  expect(mismatching.consentMatches).toBe(false);
});
