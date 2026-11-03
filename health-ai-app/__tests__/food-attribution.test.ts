import test from 'node:test';
import assert from 'node:assert/strict';
import { attributionPolicy, resolveFoodOrigins, type AttributionFood, type AttributionJob } from '../src/domain/meals/foodAttribution.ts';
import { VALID_RECOGNITION } from './helpers/nodeAdapters.ts';
const food: AttributionFood = { id: 'original:0', meal_revision: 1, display_name: '米饭', kcal_est: 195, protein_g: 4, fat_g: 0.4, carbs_g: 42 };
const original: AttributionJob = { id: 'original', photo_id: 'photo-1', idempotency_key: 'recognize_photo:photo-1:v2', result_json: VALID_RECOGNITION, state: 'completed' };
const origins = (f = food, jobs = [original], all = [f], photos = ['photo-1', 'photo-2']) => resolveFoodOrigins([f], jobs, all, photos)[f.id]!;
test('candidate IDs identify duplicate names without name-based attribution', () => {
  assert.equal(origins().sourcePhotoId, 'photo-1');
  assert.equal(origins({ ...food, id: 'unrelated' }).attribution, 'unknown');
  assert.equal(origins({ ...food, protein_g: 9 }).attribution, 'unknown');
  assert.equal(origins({ ...food, id: 'original:00' }).attribution, 'unknown');
});
for (const json of [null, '{broken', '{}', 'null', '[]']) test(`missing/damaged history is unknown: ${json}`, () => {
  assert.equal(origins(food, [{ ...original, result_json: json }]).attribution, 'unknown');
});
test('recursive accepted append copy chain strictly validates candidates and review selections', () => {
  const copy = { ...food, id: 'append:copy:original:0', meal_revision: 2 };
  const copy2 = { ...food, id: `append2:copy:${copy.id}`, meal_revision: 3 };
  const append = { ...original, id: 'append', photo_id: 'photo-2', idempotency_key: 'append_photo:v1:op', result_json: JSON.stringify({ ...JSON.parse(VALID_RECOGNITION), append_review: { status: 'accepted', baseRevision: 1, selectedIndices: [0] } }) };
  const append2 = { ...append, id: 'append2', result_json: JSON.stringify({ append_review: { status: 'accepted', baseRevision: 2 } }) };
  assert.equal(origins(copy2, [original, append, append2], [food, copy, copy2]).sourcePhotoId, 'photo-1');
  assert.equal(origins({ ...food, id: 'append:0', meal_revision: 2 }, [append]).sourcePhotoId, 'photo-2');
  assert.equal(origins({ ...food, id: 'append:0', meal_revision: 2 }, [{ ...append, result_json: VALID_RECOGNITION }]).attribution, 'unknown');
  assert.equal(origins(copy, [original, append], [{ ...food, kcal_est: 1 }, copy]).attribution, 'unknown');
});
test('legacy whole-meal correction in multi-photo meal is unknown, single-photo equivalent stays direct', () => {
  const j = { ...original, idempotency_key: 'recognize_photo:photo-1:v2:original' };
  assert.equal(origins(food, [j]).attribution, 'unknown');
  assert.equal(origins(food, [j], [food], ['photo-1']).sourcePhotoId, 'photo-1');
});
test('explicit versioned snapshot wins over ID reconstruction, malformed entries are unknown', () => {
  const origin = { sourcePhotoId: 'photo-2', sourceJobId: 'confirmed', candidateIndex: 1, attribution: 'user_confirmed' };
  const job = { ...original, result_json: JSON.stringify({ ...JSON.parse(VALID_RECOGNITION), nutrition_review: { attributionSnapshot: { version: 1, baseRevision: 0, appliedRevision: 1, origins: { [food.id]: origin } } } }) };
  assert.equal(origins(food, [job]).sourcePhotoId, 'photo-2');
  const corrupt = JSON.parse(job.result_json); corrupt.nutrition_review.attributionSnapshot.origins[food.id].candidateIndex = -1;
  assert.equal(origins(food, [{ ...job, result_json: JSON.stringify(corrupt) }]).attribution, 'unknown');
});
for (const policy of ['manual_select', 'photo_only', 'block'] as const) test(`unknown policy ${policy}`, () => {
  const o = { known: origins(), unknown: origins({ ...food, id: 'missing' }) };
  const p = attributionPolicy(o, 'photo-1', policy);
  assert.equal(p.hasUnknown, true);
  assert.equal(p.blocked, policy === 'block');
  assert.equal(p.photoOnly, policy === 'photo_only');
  assert.deepEqual(p.defaultRemovedIds, policy === 'photo_only' ? [] : ['known']);
  assert.equal(attributionPolicy({ known: o.known }, 'photo-1', policy).blocked, false);
});

test('all policy enforcement branches including explicit photo-only and manual removal', async () => {
  const { validateAttributionSelection } = await import('../src/domain/meals/foodAttribution.ts');
  const o = { unknown: origins({ ...food, id: 'missing' }) };
  for (const policy of ['manual_select', 'photo_only', 'block'] as const) {
    const p = attributionPolicy(o, 'photo-1', policy);
    const normal = { selectedIndices: [0], removedFoodIds: ['unknown'] };
    const photoOnly = { selectedIndices: [], removedFoodIds: ['unknown'], confirmPhotoOnly: true };
    if (policy === 'manual_select') assert.deepEqual(validateAttributionSelection(p, normal), ['unknown']);
    else assert.throws(() => validateAttributionSelection(p, normal), /归属不明/);
    if (policy === 'block') assert.throws(() => validateAttributionSelection(p, photoOnly), /归属不明/);
    else assert.deepEqual(validateAttributionSelection(p, photoOnly), []);
    assert.throws(() => validateAttributionSelection(p, { selectedIndices: [], removedFoodIds: [] }), /确认|归属不明/);
  }
});
