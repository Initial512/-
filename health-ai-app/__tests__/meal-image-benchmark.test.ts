import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { findMealRecord } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, okCompletion, TEST_KEY } from './helpers/nodeAdapters.ts';

type Item = { food: string; count: [number, number]; grams: number | null };
function compare(truth: Item[], response: Item[]) {
  const misses = truth.filter(item => !response.some(row => row.food === item.food)).map(item => item.food);
  const extras = response.filter(item => !truth.some(row => row.food === item.food)).map(item => item.food);
  const countErrors = [];
  const gramsErrors = [];
  for (const item of truth) {
    const row = response.find(entry => entry.food === item.food);
    if (!row) continue;
    if (row.count[0] !== item.count[0] || row.count[1] !== item.count[1]) countErrors.push(item.food);
    if (item.grams !== null && row.grams !== item.grams) gramsErrors.push(item.food);
  }
  return { misses, extras, countErrors, gramsErrors };
}

test('标准图 A 对照已完成的香港 DeepSeek 回放，定位米饭漏识别、煎蛋误识别和数量误差', async () => {
  const photo = await readFile(new URL('../../backend/ops/m3b1/synthetic-meal.jpg', import.meta.url));
  assert.equal(createHash('sha256').update(photo).digest('hex'), '77cba7b71ddc190be16a27ddca5476b33a3e7bc29ac70901914c9a2f0dccf19d');
  const truth: Item[] = [
    { food: '米饭', count: [1, 1], grams: null },
    { food: '西兰花', count: [4, 4], grams: null },
    { food: '豆腐', count: [3, 3], grams: null },
  ];
  // Response 27f18de8. Count against the underlying food, ignoring cooking method.
  const observed: Item[] = [
    { food: '煎蛋', count: [1, 1], grams: 50 },
    { food: '西兰花', count: [4, 6], grams: 55 },
    { food: '豆腐', count: [3, 3], grams: 45 },
  ];
  assert.deepEqual(compare(truth, observed), {
    misses: ['米饭'], extras: ['煎蛋'], countErrors: ['西兰花'], gramsErrors: [],
  });
});

test('标准图 B 的离线响应按两只水饺、每只 25 克校验数量和克数落库', async () => {
  const photo = new URL('./fixtures/meal-benchmark/two-dumplings.jpg', import.meta.url);
  assert.equal(createHash('sha256').update(await readFile(photo)).digest('hex'), '573b4180d38748e430902508a98e129fca76f79b0c7168eabdd5f1103e18d728');
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    env.setResponder(async () => okCompletion(JSON.stringify({
      food_items: [{
        display_name: '水饺', visual_evidence: '盘中两只带褶皱水饺',
        estimated_portion_g: 50, portion_lower_g: 44, portion_upper_g: 56,
        kcal: 90, protein_g: 4, fat_g: 2, carbs_g: 14, preparation: '水煮',
        portion: { group: 'a', region: '餐盘', scope: 'meal', kind: 'dumpling', size: 'medium',
          count: [2, 2], unit_g: [22, 28], basis: '两只水饺，每只约 25 g' },
        possible_hidden_ingredients: [], needs_user_confirmation: false,
      }],
      shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: [],
    })));
    const { mealId } = await submitPhoto(env.deps, { clientOpId: 'meal-reference-b', sourceUri: fileURLToPath(photo),
      captureSource: 'library', width: 320, height: 240, recognizeWithConsent: true });
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    const saved = await findMealRecord(env.deps.db, mealId);
    const foods: { display_name: string; visible_count: [number, number]; estimated_portion_g: number }[] =
      JSON.parse(saved?.snapshot_foods_json ?? '[]');
    assert.deepEqual(compare([{ food: '水饺', count: [2, 2], grams: 50 }],
      foods.map(row => ({ food: row.display_name, count: row.visible_count, grams: row.estimated_portion_g }))),
    { misses: [], extras: [], countErrors: [], gramsErrors: [] });
    assert.equal(env.calls.length, 1);
  } finally {
    env.cleanup();
  }
});
