import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { createMealEditing } from '../src/application/mealEditing.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import type { StoredFoodCorrection } from '../src/domain/meals/manualNutrition.ts';
import { resolveAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { initializeSyncState } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { authorizeJobs } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, okCompletion, TEST_KEY, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function fixture(context: TestContext) {
  const env = await makeEnv();
  context.after(env.cleanup);
  const { db, keys } = env.deps;
  await keys.save(TEST_KEY);
  await keys.markVerified(env.clock.t);
  const recognition = JSON.parse(VALID_RECOGNITION);
  const rice = recognition.food_items[0];
  recognition.food_items.push({
    ...rice, display_name: '鸡蛋', kcal: 80, protein_g: 6, fat_g: 5, carbs_g: 1,
    portion: { ...rice.portion, group: 'egg' },
  });
  env.setResponder(async () => okCompletion(JSON.stringify(recognition)));
  const input = { clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'meal.jpg'),
    captureSource: 'camera' as const, width: 320, height: 240 };
  const { mealId } = await submitPhoto(env.deps, { ...input, recognizeWithConsent: true });
  await runPendingJobs(env.deps);
  const egg = (await db.getFirstAsync<{ id: string; source_photo_id: string }>(
    "SELECT id,source_photo_id FROM food_items WHERE meal_id=? AND display_name='鸡蛋'", [mealId]))!;
  const original = egg.source_photo_id;
  const editing = createMealEditing(env.deps);
  await editing.correctFood(mealId, 'linked', { foodId: egg.id, name: '鸡蛋', portion: '50g' });
  await editing.correctFood(mealId, 'manual', { foodId: null, name: '苹果', portion: '100g' });
  env.clock.t++;
  const { jobId } = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'second' });
  env.setResponder(async () => okCompletion(VALID_RECOGNITION));
  await authorizeJobs(db, [jobId], (await keys.verifiedInstance())!, env.clock.t, 'manual');
  await runPendingJobs(env.deps);
  await resolveAppend(db, mealId, jobId, [0], ++env.clock.t);
  const second = (await db.getFirstAsync<{ photo_id: string }>('SELECT photo_id FROM ai_jobs WHERE id=?', [jobId]))!.photo_id;
  const foods = await db.getAllAsync<{ id: string; source_photo_id: string }>(
    "SELECT id,source_photo_id FROM food_items WHERE meal_id=? AND status='active'", [mealId]);
  const firstFood = foods.find(food => food.source_photo_id === original)!.id;
  const secondFood = foods.find(food => food.source_photo_id === second)!.id;
  await editing.updateIntake({ mealId, foodId: firstFood, ratio: 0.25 });
  await initializeSyncState(db, { ownerUserId: 'synthetic-owner', datasetId: 'synthetic-dataset', deviceId: 'synthetic-device' }, env.clock.t);
  const read = async () => {
    const view = await editing.readRecordView(mealId);
    const foods = JSON.parse(view.record!.snapshot_foods_json!) as { id: string; intake_ratio: number; kcal: number }[];
    const corrections = JSON.parse(view.record!.food_corrections_json!) as StoredFoodCorrection[];
    return { ...view, foods, corrections, ratios: Object.fromEntries([...foods, ...corrections].map(food => [food.id, food.intake_ratio])) };
  };
  return { env, db, mealId, editing, original, second, firstFood, secondFood, jobId, read };
}

test('photo intake changes just that photo and its linked replacement, preserving unlinked manual food and meal synchronization', async context => {
  const { env, db, mealId, editing, original, second, firstFood, secondFood, read } = await fixture(context);
  const before = await read();
  assert.deepEqual(JSON.parse(before.record!.food_source_photos_json!), {
    foods: { [firstFood]: original, [secondFood]: second },
    corrections: { linked: original, manual: null },
  });
  assert.deepEqual(before.ratios, { [firstFood]: 0.25, [secondFood]: 1, linked: 1, manual: 1 });
  assert.equal(await db.getFirstAsync('SELECT 1 FROM sync_outbox'), null, 'reading a mixed historical ratio does not write');
  assert.deepEqual((await read()).ratios, before.ratios);
  const linked = before.corrections.find(food => food.id === 'linked')!.estimate!.nutrients;
  const rice = { kcal: 195, protein: 4, fat: 0.4, carbs: 42 } as const;
  const previous = before.meal!.nutrition!;
  const originalPhotos = await db.getAllAsync('SELECT * FROM meal_photos WHERE meal_id=? ORDER BY id', [mealId]);

  await editing.updatePhotoIntake({ mealId, photoId: original, ratio: 0.5 });
  const after = await read();
  assert.deepEqual(after.ratios, { [firstFood]: 0.5, [secondFood]: 1, linked: 0.5, manual: 1 });
  for (const key of ['kcal', 'protein', 'fat', 'carbs'] as const) {
    assert.ok(Math.abs(after.meal!.nutrition![key] - (previous[key] + rice[key] * 0.25 - linked[key] * 0.5)) < 1e-9);
  }
  assert.deepEqual(await db.getAllAsync('SELECT * FROM meal_photos WHERE meal_id=? ORDER BY id', [mealId]), originalPhotos);
  const outbox = await db.getAllAsync("SELECT operation_id,entity_type,entity_id,state FROM sync_outbox");
  assert.equal(outbox.length, 1);
  assert.equal((outbox[0] as { entity_id: string }).entity_id, mealId);
  await editing.updatePhotoIntake({ mealId, photoId: original, ratio: 0.5 });
  assert.deepEqual(await db.getAllAsync("SELECT operation_id,entity_type,entity_id,state FROM sync_outbox"), outbox);
  await editing.updatePhotoIntake({ mealId, photoId: null, ratio: 0.25 });
  assert.deepEqual((await read()).ratios, { [firstFood]: 0.5, [secondFood]: 1, linked: 0.5, manual: 0.25 });
  assert.equal(env.calls.length, 2, 'neither a scoped intake edit nor a read triggers AI');
});

test('photo intake rolls back all writes on failure and rejects change during recognition', async context => {
  const { db, mealId, editing, original, jobId, read } = await fixture(context);
  const baseline = (await read()).ratios;
  await db.execAsync(`CREATE TRIGGER fail_photo_intake BEFORE UPDATE OF intake_ratio ON meal_food_corrections
    WHEN NEW.id='linked' BEGIN SELECT RAISE(ABORT,'synthetic correction failure'); END;`);
  await assert.rejects(editing.updatePhotoIntake({ mealId, photoId: original, ratio: 0.5 }), /synthetic correction failure/);
  assert.deepEqual((await read()).ratios, baseline);
  assert.equal(await db.getFirstAsync('SELECT 1 FROM sync_outbox'), null, 'the sync trigger is rolled back with the food write');
  await db.runAsync("UPDATE ai_jobs SET state='processing' WHERE id=?", [jobId]);
  await assert.rejects(editing.updatePhotoIntake({ mealId, photoId: original, ratio: 0.5 }), /正在识别/);
  assert.deepEqual((await read()).ratios, baseline);
});
