import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import * as dashboardRepository from '../src/infrastructure/persistence/dashboardRepository.ts';
import * as mealRepository from '../src/infrastructure/persistence/mealRepository.ts';
import { createMealEditing } from '../src/application/mealEditing.ts';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { MealDateEditError } from '../src/domain/time/mealDateEdit.ts';
import { MealEditDeletedError } from '../src/infrastructure/persistence/mealRepository.ts';
import { addDays, formatClock } from '../src/domain/time/display.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let env: TestEnv;
let mealId: string;
let today: string;
let minDate: string;
let originalCapturedAt: number;

beforeEach(async () => {
  env = await makeEnv();
  today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
  minDate = addDays(today, -7);
  mealId = (await submitPhoto(env.deps, {
    clientOpId: 'editing-use-case', sourceUri: await writeFakePhoto(env.srcDir, 'editing-use-case.jpg'),
    captureSource: 'camera', width: 10, height: 10,
  })).mealId;
  originalCapturedAt = (await env.deps.db.getFirstAsync<{ captured_at_utc: number }>(
    'SELECT captured_at_utc FROM meals WHERE id=?', [mealId]))!.captured_at_utc;
});

afterEach(() => {
  env.cleanup();
  jest.restoreAllMocks();
});

const editing = () => createMealEditing({ db: env.deps.db, now: env.deps.now, tzOffsetMin: env.deps.tzOffsetMin });

async function mealRow() {
  return env.deps.db.getFirstAsync<{ statistics_date: string; captured_at_utc: number; meal_type: string | null }>(
    'SELECT statistics_date,captured_at_utc,meal_type FROM meals WHERE id=?', [mealId]);
}

test('修改日期：统计日更新，原有当地时钟不变', async () => {
  await editing().updateDate({ mealId, selectedDate: '2026-10-20', minDate, today });
  const row = await mealRow();
  expect(row?.statistics_date).toBe('2026-10-20');
  expect(formatClock(row!.captured_at_utc, env.deps.tzOffsetMin())).toBe(formatClock(originalCapturedAt, env.deps.tzOffsetMin()));
});

test('低于日期下限：原错误类型抛出，事务回滚后记录不变', async () => {
  await expect(editing().updateDate({ mealId, selectedDate: '2026-10-18', minDate, today }))
    .rejects.toBeInstanceOf(MealDateEditError);
  const row = await mealRow();
  expect(row?.statistics_date).toBe(today);
  expect(row?.captured_at_utc).toBe(originalCapturedAt);
});

test('记录已删除：修改日期抛 MealEditDeletedError', async () => {
  await deleteMeal(env.deps, mealId);
  await expect(editing().updateDate({ mealId, selectedDate: '2026-10-20', minDate, today }))
    .rejects.toBeInstanceOf(MealEditDeletedError);
});

test('修改餐次：只改 meal_type，统计日与拍摄时间不变', async () => {
  await editing().updateType({ mealId, slot: '加餐' });
  const row = await mealRow();
  expect(row?.meal_type).toBe('加餐');
  expect(row?.statistics_date).toBe(today);
  expect(row?.captured_at_utc).toBe(originalCapturedAt);
});

test('记录已删除：修改餐次抛 MealEditDeletedError', async () => {
  await deleteMeal(env.deps, mealId);
  await expect(editing().updateType({ mealId, slot: '加餐' })).rejects.toBeInstanceOf(MealEditDeletedError);
});

test('编辑后视图：读取真实 SQLite 的记录与当日餐食', async () => {
  const view = await editing().readRecordView(mealId);
  expect(view.record?.meal_id).toBe(mealId);
  expect(view.record?.statistics_date).toBe(today);
  expect(view.meal?.id).toBe(mealId);
});

test('编辑后视图：记录不存在时返回空视图', async () => {
  const view = await editing().readRecordView('missing-meal');
  expect(view.record).toBeNull();
  expect(view.meal).toBeNull();
});

test('重拍读取：返回真实餐食；记录不存在时返回 null', async () => {
  expect((await editing().readRecord(mealId))?.meal_id).toBe(mealId);
  expect(await editing().readRecord('missing-meal')).toBeNull();
});

test('重拍删除前置条件：沿用 SQLite 查询结果，缺失记录不可删除', async () => {
  expect(await editing().canDiscardForRetake(mealId)).toBe(false);
  await env.deps.db.runAsync("UPDATE ai_jobs SET state='failed_final' WHERE meal_id=?", [mealId]);
  expect(await editing().canDiscardForRetake(mealId)).toBe(true);
  expect(await editing().canDiscardForRetake('missing-meal')).toBe(false);
});

test('重拍记录读取失败：原样向调用方传播', async () => {
  jest.spyOn(mealRepository, 'findMealRecord').mockRejectedValueOnce(new Error('meal read failed'));
  await expect(editing().readRecord(mealId)).rejects.toThrow('meal read failed');
});

test('编辑后视图：读取失败时错误向上传播', async () => {
  jest.spyOn(dashboardRepository, 'loadDashboard').mockRejectedValueOnce(new Error('dashboard failed'));
  await expect(editing().readRecordView(mealId)).rejects.toThrow('dashboard failed');
});
