import test from 'node:test';
import assert from 'node:assert/strict';
import { planIntakeCarryover } from '../src/domain/meals/intakeCarryover.ts';
import { queueMealCorrection, setFoodIntake, findMealRecord, authorizeJobs } from '../src/infrastructure/persistence/mealRepository.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { listMealPhotos } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { resolveMealReplacement } from '../src/application/replaceMealPhoto.ts';
import { pendingReplace } from '../src/infrastructure/persistence/replacePhotoRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { recognizeLatestPhoto as runPendingJobs, seedLegacyReview } from './helpers/explicitRecognition.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { makeEnv, okCompletion, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

type Food = {
  display_name: string; visual_evidence: string; estimated_portion_g: number; portion_lower_g: number; portion_upper_g: number;
  preparation: string; possible_hidden_ingredients: string[]; needs_user_confirmation: boolean;
  portion: { group: string; region: string; scope: 'meal'; kind: 'mixed'; size: 'medium'; basis: string };
  kcal: number; protein_g: number; fat_g: number; carbs_g: number;
};

function food(name: string, kcal: number, group: string): Food {
  return {
    display_name: name, visual_evidence: '合成证据', estimated_portion_g: 100, portion_lower_g: 80, portion_upper_g: 120,
    preparation: '炒', possible_hidden_ingredients: [], needs_user_confirmation: false,
    portion: { group, region: '主盘', scope: 'meal', kind: 'mixed', size: 'medium', basis: '按餐盘估算' },
    kcal, protein_g: kcal / 20, fat_g: kcal / 30, carbs_g: kcal / 8,
  };
}

const recognition = (...foods: Food[]) => ({
  food_items: foods, shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: [],
});

test('局部纠正 planner 只沿用同照片唯一同名旧食物的比例；歧义时回退 1 并提示', () => {
  const old = [
    { display_name: '米饭', intake_ratio: 0.5, source_photo_id: 'p1' },
    { display_name: '鸡蛋', intake_ratio: 0.25, source_photo_id: 'p1' },
    { display_name: '米饭', intake_ratio: 1, source_photo_id: 'p2' },
  ];
  const plan = planIntakeCarryover(old, ['米饭', '鸡蛋', '新菜'], 'p1');
  assert.deepEqual(plan.ratios, [0.5, 0.25, 1]);
  assert.deepEqual(plan.warnings, []);

  const ambiguous = planIntakeCarryover([
    { display_name: '米饭', intake_ratio: 0.5, source_photo_id: 'p1' },
    { display_name: '米饭', intake_ratio: 1, source_photo_id: 'p1' },
  ], ['米饭'], 'p1');
  assert.deepEqual(ambiguous.ratios, [1]);
  assert.deepEqual(ambiguous.warnings, [{ display_name: '米饭', previous_ratios: [0.5] }]);

  const duplicateNew = planIntakeCarryover([{ display_name: '米饭', intake_ratio: 0.25, source_photo_id: 'p1' }], ['米饭', '米饭'], 'p1');
  assert.deepEqual(duplicateNew.ratios, [1, 1]);
  assert.deepEqual(duplicateNew.warnings, [{ display_name: '米饭', previous_ratios: [0.25] }]);

  const otherPhoto = planIntakeCarryover([{ display_name: '米饭', intake_ratio: 0.5, source_photo_id: 'p2' }], ['米饭'], 'p1');
  assert.deepEqual(otherPhoto.ratios, [1]);
  assert.deepEqual(otherPhoto.warnings, []);
});

async function setup(initialFoods: Food[]) {
  const env = await makeEnv();
  env.enableAi();
  env.setResponder(async () => okCompletion(JSON.stringify(recognition(...initialFoods))));
  const photo = await writeFakePhoto(env.srcDir, 'carryover.jpg');
  const { mealId } = await submitPhoto(env.deps, { clientOpId: 'carryover', sourceUri: photo, captureSource: 'camera', width: 10, height: 10 });
  assert.equal((await runPendingJobs(env.deps)).completed, 1);
  return { env, mealId };
}

async function activeFoods(env: TestEnv, mealId: string) {
  return env.deps.db.getAllAsync<{ id: string; display_name: string; intake_ratio: number }>(
    "SELECT id,display_name,intake_ratio FROM food_items WHERE meal_id=? AND status='active' ORDER BY candidate_index", [mealId]);
}

async function correct(env: TestEnv, mealId: string, description: string, foods: Food[]) {
  env.setResponder(async () => okCompletion(JSON.stringify(recognition(...foods))));
  await queueMealCorrection(env.deps.db, {
    mealId, jobId: 'carryover-correct', description, promptVersion: PROMPT_VERSION,
    now: ++env.clock.t, keyInstanceId: (await env.deps.visionGateway?.identity())!,
  });
  return runPendingJobs(env.deps);
}

for (const ratio of [0.5, 0.25] as const) {
  test(`全量重新识别不继承旧比例 ${ratio}：同照片同名新食物使用 1`, async () => {
    const { env, mealId } = await setup([food('米饭', 195, 'a')]);
    try {
      const [old] = await activeFoods(env, mealId);
      await setFoodIntake(env.deps.db, mealId, old!.id, ratio, ++env.clock.t);
      const beforeRevision = (await findMealRecord(env.deps.db, mealId))!.revision;
      const result = await correct(env, mealId, '重新识别', [food('米饭', 195, 'a'), food('炒青菜', 80, 'b')]);
      assert.equal(result.completed, 1);
      const foods = await activeFoods(env, mealId);
      assert.deepEqual(foods.map(f => [f.display_name, f.intake_ratio]), [['米饭', 1], ['炒青菜', 1]]);
      const dash = await loadDashboard(env.deps.db, env.clock.t, 480);
      assert.equal(dash.meals.length, 1);
      assert.equal(dash.total?.kcal, 275);
      assert.equal((await findMealRecord(env.deps.db, mealId))!.revision, beforeRevision + 1);
    } finally { env.cleanup(); }
  });
}

test('多食物全量重新识别：名称和数量变化后全部比例重置，热量与三大营养素按新结果重算', async () => {
  const { env, mealId } = await setup([food('米饭', 195, 'a'), food('鸡蛋', 100, 'b')]);
  try {
    const before = await activeFoods(env, mealId);
    assert.equal(before.length, 2);
    await setFoodIntake(env.deps.db, mealId, before[0]!.id, 0.5, ++env.clock.t);
    await setFoodIntake(env.deps.db, mealId, before[1]!.id, 0.25, ++env.clock.t);
    const result = await correct(env, mealId, '重新识别', [food('米饭', 195, 'a'), food('炒青菜', 80, 'c')]);
    assert.equal(result.completed, 1);
    const after = await activeFoods(env, mealId);
    assert.deepEqual(after.map(f => [f.display_name, f.intake_ratio]), [['米饭', 1], ['炒青菜', 1]]);
    const total = (await loadDashboard(env.deps.db, env.clock.t, 480)).total;
    assert.equal(total?.kcal, 275);
    assert.ok(Math.abs((total?.protein ?? NaN) - 13.75) < 1e-9);
    assert.ok(Math.abs((total?.fat ?? NaN) - (6.5 + 80 / 30)) < 1e-9);
    assert.ok(Math.abs((total?.carbs ?? NaN) - 34.375) < 1e-9);
    assert.equal(JSON.parse((await findMealRecord(env.deps.db, mealId))!.result_json!).ratio_carryover, undefined);
  } finally { env.cleanup(); }
});

test('re-recognition failure keeps old foods, ratios and dashboard unchanged', async () => {
  const { env, mealId } = await setup([food('米饭', 195, 'a')]);
  try {
    const [old] = await activeFoods(env, mealId);
    await setFoodIntake(env.deps.db, mealId, old!.id, 0.5, ++env.clock.t);
    const before = await loadDashboard(env.deps.db, env.clock.t, 480);
    env.setResponder(async () => ({ status: 400, body: '{}' }));
    await queueMealCorrection(env.deps.db, {
      mealId, jobId: 'carryover-failed', description: '重新识别', promptVersion: PROMPT_VERSION,
      now: ++env.clock.t, keyInstanceId: (await env.deps.visionGateway?.identity())!,
    });
    await runPendingJobs(env.deps);
    assert.deepEqual((await activeFoods(env, mealId)).map(f => [f.display_name, f.intake_ratio]), [['米饭', 0.5]]);
    assert.deepEqual(await loadDashboard(env.deps.db, env.clock.t, 480).then(d => d.total), before.total);
  } finally { env.cleanup(); }
});

test('multi-photo correction keeps kept-food ratios and carries the removed target photo ratio to its new food', async () => {
  const { env, mealId } = await setup([food('米饭', 195, 'a')]);
  try {
    const appended = await appendMealPhoto(env.deps, {
      sourceUri: await writeFakePhoto(env.srcDir, 'second.jpg'), captureSource: 'camera', width: 10, height: 10,
      clientOpId: 'second', mealId,
    });
    env.setResponder(async () => okCompletion(JSON.stringify(recognition(food('鸡蛋', 80, 'b')))));
    await authorizeJobs(env.deps.db, [appended.jobId], (await env.deps.visionGateway?.identity())!, ++env.clock.t, 'manual');
    await runPendingJobs(env.deps, { acceptAppendFoods: true });
    const photos = await listMealPhotos(env.deps.db, mealId);
    assert.equal(photos.length, 2);
    const rice = (await activeFoods(env, mealId)).find(f => f.display_name === '米饭')!;
    await setFoodIntake(env.deps.db, mealId, rice.id, 0.5, ++env.clock.t);

    const jobId = 'multi-carryover-correct';
    env.setResponder(async () => okCompletion(JSON.stringify(recognition(food('米饭', 195, 'a'), food('炒青菜', 80, 'c')))));
    await queueMealCorrection(env.deps.db, {
      mealId, jobId, description: '本张说明', targetPhotoId: photos[0]!.id, promptVersion: PROMPT_VERSION,
      now: ++env.clock.t, keyInstanceId: (await env.deps.visionGateway?.identity())!,
    });
    await seedLegacyReview(env, jobId, JSON.stringify(recognition(food('米饭', 195, 'a'), food('炒青菜', 80, 'c'))));
    assert.equal((await pendingReplace(env.deps.db, mealId))?.jobId, jobId);
    await resolveMealReplacement(env.deps, mealId, jobId, true);

    const after = await activeFoods(env, mealId);
    assert.equal(after.length, 3);
    assert.equal(after.find(f => f.display_name === '米饭')?.intake_ratio, 0.5);
    assert.equal(after.find(f => f.display_name === '鸡蛋')?.intake_ratio, 1);
    assert.equal(after.find(f => f.display_name === '炒青菜')?.intake_ratio, 1);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 195 * 0.5 + 80 + 80);
    assert.equal(JSON.parse((await findMealRecord(env.deps.db, mealId))!.result_json!).ratio_carryover, undefined);
  } finally { env.cleanup(); }
});

test('歧义同名全量重新识别同样重置为 1，且不再写入继承警告', async () => {
  const { env, mealId } = await setup([food('米饭', 195, 'a'), food('米饭', 100, 'b')]);
  try {
    const foods = await activeFoods(env, mealId);
    assert.equal(foods.length, 2);
    await setFoodIntake(env.deps.db, mealId, foods[0]!.id, 0.5, ++env.clock.t);
    const result = await correct(env, mealId, '重新识别', [food('米饭', 195, 'a')]);
    assert.equal(result.completed, 1);
    const after = await activeFoods(env, mealId);
    assert.deepEqual(after.map(f => [f.display_name, f.intake_ratio]), [['米饭', 1]]);
    const record = await findMealRecord(env.deps.db, mealId);
    const stored = JSON.parse(record!.result_json!);
    assert.equal(stored.ratio_carryover, undefined);
  } finally { env.cleanup(); }
});

test('追加照片不回归：旧食物保留原比例，新食物默认 1 且正常累计', async () => {
  const { env, mealId } = await setup([food('米饭', 195, 'a')]);
  try {
    const [old] = await activeFoods(env, mealId);
    await setFoodIntake(env.deps.db, mealId, old!.id, 0.5, ++env.clock.t);
    const appended = await appendMealPhoto(env.deps, {
      sourceUri: await writeFakePhoto(env.srcDir, 'append-only.jpg'), captureSource: 'camera', width: 10, height: 10,
      clientOpId: 'append-only', mealId,
    });
    env.setResponder(async () => okCompletion(JSON.stringify(recognition(food('鸡蛋', 80, 'b')))));
    await authorizeJobs(env.deps.db, [appended.jobId], (await env.deps.visionGateway?.identity())!, ++env.clock.t, 'manual');
    assert.equal((await runPendingJobs(env.deps, { acceptAppendFoods: true })).completed, 1);
    const after = await activeFoods(env, mealId);
    assert.deepEqual(after.map(f => [f.display_name, f.intake_ratio]), [['米饭', 0.5], ['鸡蛋', 1]]);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 195 * 0.5 + 80);
  } finally { env.cleanup(); }
});
