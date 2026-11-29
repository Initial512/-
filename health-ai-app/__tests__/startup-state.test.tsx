import { afterEach, beforeEach, expect, test } from '@jest/globals';
import { prepareStartupState } from '../src/application/startupQueries.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { recognizeLatestPhoto as runPendingJobs, seedLegacyReview } from './helpers/explicitRecognition.ts';
import { saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { pendingAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

const PROFILE = { sex: 'male' as const, age: 30, heightCm: 170, weightKg: 70, activity: 'moderate' as const, goal: 'maintain' as const, healthScope: 'general' as const };
let env: TestEnv;

beforeEach(async () => { env = await makeEnv(); });
afterEach(() => env.cleanup());

test('全新安装：可读取档案状态但无档案、无餐食', async () => {
  const startup = await prepareStartupState(env.deps);
  expect(startup).toEqual({ planningReadable: true, hasProfile: false, onboardingSeen: false, mealCount: 0 });
});

test('已有档案与餐食：返回 hasProfile / onboardingSeen / mealCount', async () => {
  await saveHealthProfile(env.deps.db, PROFILE, null, env.clock.t);
  await submitPhoto(env.deps, {
    clientOpId: 'startup-meal', sourceUri: await writeFakePhoto(env.srcDir, 'startup-meal.jpg'),
    captureSource: 'camera', width: 10, height: 10,
  });
  const startup = await prepareStartupState(env.deps);
  expect(startup.hasProfile).toBe(true);
  expect(startup.onboardingSeen).toBe(true);
  expect(startup.mealCount).toBe(1);
});

test('启动时并入旧的待确认新增食物', async () => {
  env.enableAi();
  const { mealId } = await submitPhoto(env.deps, {
    clientOpId: 'startup-base', sourceUri: await writeFakePhoto(env.srcDir, 'startup-base.jpg'),
    captureSource: 'camera', width: 10, height: 10,
  });
  await runPendingJobs(env.deps);
  const appended = await appendMealPhoto(env.deps, {
    mealId, clientOpId: 'startup-append', sourceUri: await writeFakePhoto(env.srcDir, 'startup-append.jpg'),
    captureSource: 'library', width: 10, height: 10,
  });
  await seedLegacyReview(env, appended.jobId);
  expect((await pendingAppend(env.deps.db, mealId))?.jobId).toBe(appended.jobId);

  await prepareStartupState(env.deps);
  expect(await pendingAppend(env.deps.db, mealId)).toBeNull();
});
