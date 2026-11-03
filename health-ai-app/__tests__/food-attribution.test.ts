import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFoodAttribution } from '../src/infrastructure/persistence/foodAttributionRepository.ts';
import { validateAttributionSelection } from '../src/domain/meals/foodAttribution.ts';
test('missing explicit source blocks submission rather than guessing from IDs or macros', async () => {
  const tx = { getAllAsync: async <T>() => [{ id: 'job:0', source_photo_id: null, source_job_id: null, candidate_index: null }] as T[] };
  await assert.rejects(loadFoodAttribution(tx, 'meal', 1), /来源数据缺失/);
});
test('photo-only must be confirmed and always preserves existing food', () => {
  assert.throws(() => validateAttributionSelection({ selectedIndices: [], removedFoodIds: ['old'] }), /明确确认/);
  assert.deepEqual(validateAttributionSelection({ selectedIndices: [], removedFoodIds: ['old'], confirmPhotoOnly: true }), []);
});
