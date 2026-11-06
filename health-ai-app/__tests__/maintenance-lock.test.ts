import test from 'node:test';
import assert from 'node:assert/strict';
import { isMaintenanceActive, withLocalActivity, withMaintenance } from '../src/infrastructure/maintenanceLock.ts';
import { saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { setMealType } from '../src/infrastructure/persistence/mealRepository.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

const PROFILE = { sex: 'male' as const, age: 30, heightCm: 170, weightKg: 70, activity: 'moderate' as const, goal: 'maintain' as const, healthScope: 'general' as const };

test('维护锁同时阻断健康档案与餐食仓储写入，结束后释放', async () => {
  const env = await makeEnv();
  try {
    const { mealId } = await submitPhoto(env.deps, {
      clientOpId: 'lock-meal', sourceUri: await writeFakePhoto(env.srcDir, 'lock-meal.jpg'),
      captureSource: 'camera', width: 10, height: 10,
    });
    assert.equal(isMaintenanceActive(), false);

    const observed: boolean[] = [];
    await withMaintenance(async () => {
      observed.push(isMaintenanceActive());
      await assert.rejects(() => saveHealthProfile(env.deps.db, PROFILE, null, env.clock.t), /正在清除数据/);
      await assert.rejects(() => setMealType(env.deps.db, mealId, '加餐', env.clock.t), /正在清除数据/);
      await assert.rejects(() => withLocalActivity(async () => undefined), /正在清除数据/);
    });

    assert.deepEqual(observed, [true], '锁在维护任务执行期间处于激活状态');
    assert.equal(isMaintenanceActive(), false, '维护结束后锁已释放');

    await saveHealthProfile(env.deps.db, PROFILE, null, env.clock.t);
    await setMealType(env.deps.db, mealId, '加餐', env.clock.t);
    assert.equal((await env.deps.db.getFirstAsync<{ meal_type: string }>('SELECT meal_type FROM meals WHERE id=?', [mealId]))?.meal_type, '加餐');
  } finally { env.cleanup(); }
});

test('维护任务抛错后不会留下永久锁', async () => {
  const env = await makeEnv();
  try {
    await assert.rejects(() => withMaintenance(async () => { throw new Error('maintenance boom'); }), /maintenance boom/);
    assert.equal(isMaintenanceActive(), false);
    await saveHealthProfile(env.deps.db, PROFILE, null, env.clock.t);
  } finally { env.cleanup(); }
});

test('维护进行中再次进入会被拒绝，释放后可再次进入', async () => {
  const env = await makeEnv();
  try {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const first = withMaintenance(async () => { await gate; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(isMaintenanceActive(), true);
    await assert.rejects(() => withMaintenance(async () => undefined), /正在清除数据/);
    release();
    await first;
    assert.equal(isMaintenanceActive(), false);
    await withMaintenance(async () => undefined);
  } finally { env.cleanup(); }
});
