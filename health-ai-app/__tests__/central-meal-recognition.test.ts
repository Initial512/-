import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { createMealEditing } from '../src/application/mealEditing.ts';
import { recognitionFromRow } from '../src/application/recognitionResult.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { parseCentralMealRecognition, parseFoodRecognition } from '../src/infrastructure/deepseek/foodRecognition.ts';
import { applyRemoteRecord, initializeSyncState, serializeDirtyOutbox, serializeEntity, withRemoteApplyGuard,
  type SyncRecord } from '../src/infrastructure/persistence/cloudSyncRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { cancelMeal, queueMealCorrection } from '../src/infrastructure/persistence/mealRepository.ts';
import { recognizeLatestPhoto } from './helpers/explicitRecognition.ts';
import { makeEnv, okCompletion, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

const bento = {
  format: 'central-meal-v1', meal_name: '鸡肉便当', dishes: ['米饭', '鸡肉', '西兰花'],
  ingredients: ['鸡肉', '西兰花'], grams: 440, kcal: 560, carbs_g: 72, fat_g: 16, protein_g: 32,
};

const v2Bento = {
  format: 'central-meal-v2', meal_name: '鸡肉便当', dishes: ['米饭', '鸡肉', '西兰花'],
  grams: 440, kcal: 560, carbs_g: 72, fat_g: 16, protein_g: 32,
};

const olderV2Bento = { ...v2Bento, analysis: '米饭、主菜和蔬菜分区摆放在同一个餐盒里。' };

const composite = {
  format: 'central-meal-v1', meal_name: '番茄炒蛋', dishes: [], ingredients: ['番茄', '鸡蛋'],
  grams: 230, kcal: 295, carbs_g: 17, fat_g: 19, protein_g: 14,
};

async function recognize(context: TestContext, response: unknown) {
  const env = await makeEnv();
  context.after(env.cleanup);
  env.enableAi();
  env.setResponder(async () => okCompletion(JSON.stringify(response)));
  const meal = await submitPhoto(env.deps, {
    clientOpId: context.name, sourceUri: await writeFakePhoto(env.srcDir, 'central.jpg'),
    captureSource: 'library', width: 320, height: 240,
  });
  const editing = createMealEditing(env.deps);
  await editing.updateType({ mealId: meal.mealId, slot: '午餐' });
  await recognizeLatestPhoto(env.deps);
  return { ...meal, env, editing };
}

for (const wire of [v2Bento, olderV2Bento]) {
  const variant = 'analysis' in wire ? 'older response' : 'new response';
  test(`central meal v2 records dishes and nutrition without analysis in the view (${variant})`, async context => {
    const { mealId, photoId, jobId, env, editing } = await recognize(context, wire);
    const { meal, record } = await editing.readRecordView(mealId);
    const recognition = recognitionFromRow(record);
    assert.deepEqual(recognition?.central_meal, { dishes: v2Bento.dishes });
    assert.deepEqual(meal?.names, ['鸡肉便当']);
    assert.equal(recognition?.food_items.length, 1);
    assert.equal(recognition?.food_items[0]?.estimated_portion_g, 440);
    assert.deepEqual(meal?.nutrition, { kcal: 560, low: 560, high: 560, carbs: 72, fat: 16, protein: 32 });
    const stored = await env.deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [jobId!]);
    assert.equal(JSON.parse(stored!.result_json).raw_response, JSON.stringify(wire));
    if ('analysis' in wire) {
      const previous = { ...JSON.parse(stored!.result_json), central_meal: { dishes: wire.dishes, analysis: wire.analysis } };
      await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=? WHERE id=?', [JSON.stringify(previous), jobId!]);
      const historical = await editing.readRecordView(mealId);
      assert.deepEqual(recognitionFromRow(historical.record)?.central_meal, { dishes: v2Bento.dishes });
      assert.deepEqual(historical.meal?.nutrition, meal?.nutrition);
    }
    await editing.updatePhotoIntake({ mealId, photoId: photoId!, ratio: 0.25 });
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, env.deps.tzOffsetMin())).total?.kcal, 140);
    assert.equal(env.calls.length, 1);
  });
}

test('central meal v2 requires dishes and nutrition and keeps the no-meal contract', async context => {
  assert.equal(parseCentralMealRecognition(JSON.stringify(v2Bento)).ok, true);
  for (const field of ['dishes', 'grams', 'kcal', 'carbs_g', 'fat_g', 'protein_g']) {
    assert.equal(parseCentralMealRecognition(JSON.stringify({ ...v2Bento, [field]: undefined })).ok, false, field);
  }
  assert.equal(parseCentralMealRecognition(JSON.stringify({ ...v2Bento, ingredients: [] })).ok, false);
  assert.equal(parseCentralMealRecognition(JSON.stringify({ ...v2Bento, notes: [] })).ok, false);
  assert.equal(parseCentralMealRecognition(JSON.stringify({ ...v2Bento, kcal: 1200 })).ok, false);
  assert.equal(parseCentralMealRecognition(JSON.stringify({ ...bento, ingredients: undefined })).ok, false);
  const single = { ...v2Bento, meal_name: '牛肉面', dishes: [] };
  const { mealId, editing } = await recognize(context, single);
  assert.deepEqual(recognitionFromRow(await editing.readRecord(mealId))?.central_meal, { dishes: [] });
  for (const unreliable_image of [false, true]) {
    const noMeal = { format: 'central-meal-v2', meal_name: null, unreliable_image };
    const parsed = parseCentralMealRecognition(JSON.stringify(noMeal));
    assert.ok(parsed.ok);
    assert.equal(parsed.value.unreliable_image, unreliable_image);
    assert.equal(parsed.value.food_items.length, 0);
    assert.equal(parsed.value.central_meal, undefined);
    assert.equal(parseCentralMealRecognition(JSON.stringify({ ...noMeal, analysis: olderV2Bento.analysis })).ok, false);
  }
});

test('a central bento persists one estimate and keeps dish and ingredient names as descriptions', async context => {
  const { mealId, photoId, editing } = await recognize(context, bento);
  const { meal, record } = await editing.readRecordView(mealId);
  const recognition = recognitionFromRow(record);
  assert.deepEqual(meal?.names, ['鸡肉便当']);
  assert.equal(meal?.mealType, '午餐');
  assert.equal(recognition?.food_items.length, 1);
  assert.equal(recognition.food_items[0]?.estimated_portion_g, 440);
  assert.deepEqual(recognition.central_meal, { dishes: bento.dishes, ingredients: bento.ingredients });
  for (const ratio of [1, 0.25, 0.5, 1] as const) {
    await editing.updatePhotoIntake({ mealId, photoId: photoId!, ratio });
    const { meal: view } = await editing.readRecordView(mealId);
    assert.equal(view?.mealType, '午餐');
    assert.deepEqual(view?.nutrition, {
      kcal: 560 * ratio, low: 560 * ratio, high: 560 * ratio,
      carbs: 72 * ratio, fat: 16 * ratio, protein: 32 * ratio,
    });
  }
});

test('a central energy conflict leaves existing meal nutrition intact and is not retried', async context => {
  const { env, mealId, editing } = await recognize(context, bento);
  const readTotal = () => loadDashboard(env.deps.db, env.clock.t, env.deps.tzOffsetMin());
  const original = await editing.readRecordView(mealId);
  assert.equal((await readTotal()).total?.kcal, 560);

  const keyInstanceId = env.deps.visionGateway!.identity()!;
  await queueMealCorrection(env.deps.db, { mealId, jobId: 'central-energy-conflict', description: '核对这份便当',
    promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId });
  env.setResponder(async () => okCompletion(JSON.stringify({ ...bento, kcal: 1200 })));
  await recognizeLatestPhoto(env.deps);

  const saved = await editing.readRecordView(mealId);
  assert.equal((await readTotal()).total?.kcal, 560, '冲突的 1,200 kcal 不应替换已入账的 560 kcal');
  assert.equal(saved.record?.result_json, original.record?.result_json);
  assert.equal(saved.record?.last_error_class, 'response_parse');
  env.clock.t += 60 * 60_000;
  await runPendingJobs(env.deps, { trigger: 'foreground' });
  assert.equal(env.calls.length, 2, '原识别和手动复核各发送一次，失败不触发后台重发');

  const fresh = await recognize(context, { ...bento, kcal: 1200 });
  assert.equal((await fresh.editing.readRecordView(fresh.mealId)).meal?.nutrition, null);
  assert.equal((await loadDashboard(fresh.env.deps.db, fresh.env.clock.t, fresh.env.deps.tzOffsetMin())).total, null);
});

test('a central estimate within the existing energy tolerance keeps the supplied kcal', async context => {
  const { env, editing, mealId } = await recognize(context, { ...bento, kcal: 590 });
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition?.kcal, 590);
  assert.equal((await loadDashboard(env.deps.db, env.clock.t, env.deps.tzOffsetMin())).total?.kcal, 590);
  assert.equal(env.calls.length, 1);
});

for (const legacy of [false, true]) {
  test(`a central half serving restores through SQLite synchronization${legacy ? ' from a legacy record without lists' : ' with both name lists'}`, async context => {
    const { env: source, editing, mealId, photoId, jobId } = await recognize(context, bento);
    const target = await makeEnv();
    context.after(target.cleanup);
    const ownerUserId = 'central-sync-owner';
    await initializeSyncState(source.deps.db, { ownerUserId, datasetId: 'old-phone', deviceId: 'source-device' }, source.clock.t);
    await initializeSyncState(target.deps.db, { ownerUserId, datasetId: 'new-phone', deviceId: 'target-device' }, target.clock.t);
    await editing.updatePhotoIntake({ mealId, photoId: photoId!, ratio: 0.5 });
    await serializeDirtyOutbox(source.deps.db, source.clock.t);
    const outgoing = await source.deps.db.getFirstAsync<{ payload_json: string }>(
      "SELECT payload_json FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]);
    assert.ok(outgoing?.payload_json);
    assert.doesNotMatch(outgoing.payload_json, /"(?:raw_response|raw_ai_response|raw_content_excerpt|result_json|food_items|format|analysis)"/);
    const payload = JSON.parse(outgoing.payload_json);
    const [job] = payload.sources;
    assert.deepEqual([job.id, job.photo_id], [jobId, photoId]);
    if (legacy) delete job.central_meal;
    const record: SyncRecord = { entity_type: 'meal', entity_id: mealId, revision: 1, deleted: false, payload };
    const apply = async (snapshot = record) => {
      let applied = false;
      await target.deps.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
        applied = await applyRemoteRecord(tx, snapshot, target.clock.t);
      }));
      return applied;
    };
    assert.equal(await apply(), true);
    assert.equal(await apply(), false);
    const restored = await createMealEditing(target.deps).readRecordView(mealId);
    assert.deepEqual(restored.meal?.names, ['鸡肉便当']);
    assert.deepEqual(restored.meal?.nutrition, { kcal: 280, low: 280, high: 280, carbs: 36, fat: 8, protein: 16 });
    assert.equal((await loadDashboard(target.deps.db, target.clock.t, target.deps.tzOffsetMin())).total?.kcal, 280);
    const names = recognitionFromRow(restored.record)?.central_meal;
    assert.deepEqual(names, legacy ? undefined : { dishes: bento.dishes, ingredients: bento.ingredients });
    assert.equal(target.calls.length, 0);
    assert.equal(await target.deps.db.getFirstAsync('SELECT 1 FROM sync_outbox'), null);

    if (!legacy) {
      assert.equal(recognitionFromRow(restored.record)?.food_items[0]?.estimated_portion_g, 440);
      await target.deps.db.readTransaction(async tx => {
        const fromRestoredDevice = await serializeEntity(tx, 'meal', mealId);
        assert.deepEqual(fromRestoredDevice.payload.sources, payload.sources, 'a later export retains the same photo/job names');
      });
      const malformed = structuredClone(payload);
      malformed.sources[0].central_meal.ingredients = [''];
      await assert.rejects(apply({ ...record, revision: 2, payload: malformed }), /名称列表无效/);
      const mismatched = structuredClone(payload);
      mismatched.sources[0].photo_id = 'wrong-photo';
      await assert.rejects(apply({ ...record, revision: 2, payload: mismatched }), /照片来源不一致/);

      const fromOlderDevice = structuredClone(payload);
      delete fromOlderDevice.sources[0].central_meal;
      assert.equal(await apply({ ...record, revision: 2, payload: fromOlderDevice }), true);
      const afterOlderDevice = await createMealEditing(target.deps).readRecordView(mealId);
      assert.equal(afterOlderDevice.meal?.nutrition?.kcal, 280);
      assert.deepEqual(recognitionFromRow(afterOlderDevice.record)?.central_meal, names);

      const retired = { ...fromOlderDevice, foods: [], meal: { ...fromOlderDevice.meal, revision: payload.meal.revision + 1 } };
      assert.equal(await apply({ ...record, revision: 3, payload: retired }), true);
      const afterRetire = await createMealEditing(target.deps).readRecordView(mealId);
      assert.equal(afterRetire.meal?.nutrition, null);
      assert.equal(recognitionFromRow(afterRetire.record)?.central_meal, undefined);
    }
  });
}

for (const wire of [bento, v2Bento]) test(`a synced central quarter serving keeps its nutrition and retires the names when the photo is deleted (${wire.format})`, async context => {
  const { env: source, editing, mealId, photoId, jobId } = await recognize(context, wire);
  const target = await makeEnv();
  context.after(target.cleanup);
  const ownerUserId = 'central-sync-deletion-owner';
  await initializeSyncState(source.deps.db, { ownerUserId, datasetId: 'source', deviceId: 'source-device' }, source.clock.t);
  await initializeSyncState(target.deps.db, { ownerUserId, datasetId: 'target', deviceId: 'target-device' }, target.clock.t);
  await editing.updatePhotoIntake({ mealId, photoId: photoId!, ratio: 0.25 });

  const exportMeal = async (env: typeof target) => {
    await serializeDirtyOutbox(env.deps.db, env.clock.t);
    const outgoing = await env.deps.db.getFirstAsync<{ payload_json: string }>(
      "SELECT payload_json FROM sync_outbox WHERE entity_type='meal' AND entity_id=?", [mealId]);
    assert.ok(outgoing?.payload_json);
    assert.doesNotMatch(outgoing.payload_json, /"(?:raw_response|raw_ai_response|raw_content_excerpt|result_json|food_items|format)"/);
    return JSON.parse(outgoing.payload_json);
  };
  const first: SyncRecord = { entity_type: 'meal', entity_id: mealId, revision: 1, deleted: false, payload: await exportMeal(source) };
  const apply = async (record: SyncRecord) => {
    let changed = false;
    await target.deps.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
      changed = await applyRemoteRecord(tx, record, target.clock.t);
    }));
    return changed;
  };
  const targetEditing = createMealEditing(target.deps);
  const read = async () => {
    const { meal, record } = await targetEditing.readRecordView(mealId);
    const dashboard = await loadDashboard(target.deps.db, target.clock.t, target.deps.tzOffsetMin());
    const recognition = recognitionFromRow(record);
    return { mealNames: meal?.names, mealKcal: meal?.nutrition?.kcal, dayKcal: dashboard.total?.kcal,
      estimatedGrams: recognition?.food_items[0]?.estimated_portion_g, labels: recognition?.central_meal ?? null };
  };

  assert.equal(await apply(first), true);
  const before = await read();
  assert.deepEqual(before, { mealNames: ['鸡肉便当'], mealKcal: 140, dayKcal: 140, estimatedGrams: 440,
    labels: 'ingredients' in wire ? { dishes: wire.dishes, ingredients: wire.ingredients } : { dishes: wire.dishes } });

  const deletedPhoto = structuredClone(first.payload) as {
    photos: { id: string; status: string }[];
    sources: { id: string; central_meal?: unknown }[];
  };
  assert.equal(deletedPhoto.photos[0]?.id, photoId);
  assert.equal(deletedPhoto.sources[0]?.id, jobId);
  deletedPhoto.photos[0]!.status = 'deleted';
  delete deletedPhoto.sources[0]!.central_meal;
  const latest = { ...first, revision: 2, payload: deletedPhoto };
  assert.equal(await apply(latest), true);
  const after = await read();
  assert.equal(await apply(latest), false);
  assert.deepEqual(await read(), after);
  assert.equal(target.calls.length, 0);

  await targetEditing.updateType({ mealId, slot: '晚餐' });
  const outbox = await exportMeal(target);
  const sourceExportedLabels = outbox.sources.some((item: { photo_id: string; central_meal?: unknown }) =>
    item.photo_id === photoId && Object.hasOwn(item, 'central_meal'));
  context.diagnostic(JSON.stringify({ nodeBuiltinModuleAvailable: typeof process.getBuiltinModule === 'function',
    before, after, sourceExportedLabels }));
  assert.deepEqual(after, { mealNames: ['鸡肉便当'], mealKcal: 140, dayKcal: 140, estimatedGrams: 440, labels: null });
  assert.equal(sourceExportedLabels, false);
  assert.equal(outbox.photos[0].status, 'deleted');
  assert.equal(outbox.foods.length, 1);
  assert.equal(outbox.foods[0].status, 'active');
  assert.equal(outbox.foods[0].intake_ratio, 0.25);

  const readStoredOrigin = async () => (await source.deps.db.getFirstAsync<{ result_json: string }>(
    'SELECT result_json FROM ai_jobs WHERE id=?', [jobId!]))?.result_json;
  const originalResult = await readStoredOrigin();
  assert.ok(originalResult);
  await source.deps.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    assert.equal(await applyRemoteRecord(tx, latest, source.clock.t, true), true);
  }));
  assert.equal(await readStoredOrigin(), originalResult, 'the original device retains its local recognition');
  if (wire.format === v2Bento.format) {
    const localRead = await editing.readRecord(mealId);
    assert.equal(recognitionFromRow(localRead)?.central_meal, undefined, 'deleted original photo retires its v2 details on the read path');
    assert.equal(JSON.parse(originalResult).raw_response, JSON.stringify(wire));
    assert.doesNotMatch(localRead!.result_json!, /"raw_response"/);
  }
  await editing.updateType({ mealId, slot: '晚餐' });
  const originOutbox = await exportMeal(source);
  const originSource = originOutbox.sources.find((item: { id: string }) => item.id === jobId);
  assert.ok(originSource);
  assert.equal(Object.hasOwn(originSource, 'central_meal'), false, 'a retained original recognition cannot export deleted-photo labels');
  if (wire.format === v2Bento.format) {
    await cancelMeal(source.deps.db, mealId, ++source.clock.t);
    assert.equal(JSON.parse((await readStoredOrigin())!).raw_response, undefined);
  }
});

test('a changed JPEG retires v2 details on the original device while keeping its local raw response', async context => {
  const { env, editing, mealId, photoId, jobId } = await recognize(context, v2Bento);
  await editing.updatePhotoIntake({ mealId, photoId: photoId!, ratio: 0.25 });
  const snapshot = await serializeEntity(env.deps.db, 'meal', mealId);
  const photos = snapshot.payload.photos as { id: string; sha256: string }[];
  assert.equal(photos[0]?.id, photoId);
  const originalSha = photos[0]!.sha256;
  const newSha = 'a'.repeat(64);
  assert.notEqual(photos[0]!.sha256, newSha);
  photos[0]!.sha256 = newSha;

  await env.deps.db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    assert.equal(await applyRemoteRecord(tx, { entity_type: 'meal', entity_id: mealId, revision: 1,
      deleted: false, payload: snapshot.payload }, env.clock.t, true), true);
  }));
  const { meal, record } = await editing.readRecordView(mealId);
  assert.equal(meal?.nutrition?.kcal, 140);
  assert.equal(recognitionFromRow(record)?.central_meal, undefined);
  assert.doesNotMatch(record!.result_json!, /"raw_response"/);
  const origin = await env.deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [jobId!]);
  assert.equal(JSON.parse(origin!.result_json).raw_response, JSON.stringify(v2Bento));
  const photo = await env.deps.db.getFirstAsync<{ sha256: string; status: string }>(
    'SELECT sha256, status FROM meal_photos WHERE id=?', [photoId!]);
  assert.equal(photo?.sha256, originalSha);
  assert.equal(photo?.status, 'local_saved');
  const exported = await serializeEntity(env.deps.db, 'meal', mealId);
  assert.doesNotMatch(JSON.stringify(exported.payload), /"central_meal"|"raw_response"/);
  assert.equal(env.calls.length, 1);
});

test('a composite dish with a rough weight is accepted and peripheral objects do not enter the snapshot', async context => {
  const { mealId, editing } = await recognize(context, composite);
  const { meal, record } = await editing.readRecordView(mealId);
  assert.deepEqual(meal?.names, ['番茄炒蛋']);
  assert.equal(meal?.nutrition?.kcal, 295);
  const recognition = recognitionFromRow(record);
  assert.deepEqual(recognition?.central_meal, { dishes: [], ingredients: ['番茄', '鸡蛋'] });
  assert.equal(recognition?.food_items[0]?.estimated_portion_g, 230);
  assert.equal(recognition?.excluded_items, undefined);
  assert.equal(parseCentralMealRecognition(JSON.stringify({
    ...composite, excluded_items: ['水杯', '残缺餐盘'],
  })).ok, false);
  assert.equal(parseCentralMealRecognition(JSON.stringify({
    ...composite, ingredients: [{ name: '鸡蛋', kcal: 140 }],
  })).ok, false);
});

test('all five meal totals are required and a name-only or missing-nutrient response never becomes nutrition', async context => {
  for (const field of ['grams', 'kcal', 'carbs_g', 'fat_g', 'protein_g'] as const) {
    const reply: Partial<typeof composite> = { ...composite };
    delete reply[field];
    const parsed = parseCentralMealRecognition(JSON.stringify(reply));
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.match(parsed.reason, new RegExp(field));
    assert.equal(parseCentralMealRecognition(JSON.stringify({ ...composite, [field]: null })).ok, false);
  }
  const { kcal, ...missingKcal } = composite;
  const { env, editing, mealId } = await recognize(context, missingKcal);
  const row = await env.deps.db.getFirstAsync<{ state: string; last_error_class: string }>('SELECT state,last_error_class FROM ai_jobs');
  assert.deepEqual({ ...row }, { state: 'failed_final', last_error_class: 'response_parse' });
  assert.equal((await editing.readRecordView(mealId)).meal?.nutrition, null);
  assert.equal(env.calls.length, 1);
  assert.equal(parseCentralMealRecognition(JSON.stringify({ ...composite, grams: 1 })).ok, false);
  assert.equal(parseCentralMealRecognition(JSON.stringify({ ...composite, protein_g: '14' })).ok, false);
});

test('clear pictures without a main meal and unreliable pictures preserve separate outcomes', async context => {
  for (const unreliable_image of [false, true]) {
    const { mealId, editing } = await recognize(context, { format: 'central-meal-v1', meal_name: null, unreliable_image });
    const { meal, record } = await editing.readRecordView(mealId);
    assert.equal(meal?.nutrition, null);
    assert.equal(recognitionFromRow(record)?.unreliable_image, unreliable_image);
  }
});

test('legacy provider responses and saved rows still use the old contract', async context => {
  const legacy = JSON.parse(VALID_RECOGNITION);
  const { mealId, editing } = await recognize(context, legacy);
  const { record, meal } = await editing.readRecordView(mealId);
  assert.equal(meal?.nutrition?.kcal, 195);
  assert.equal(recognitionFromRow(record)?.central_meal, undefined);
  delete legacy.food_items[0].portion;
  assert.equal(recognitionFromRow({ result_json: JSON.stringify(legacy) })?.food_items[0]?.display_name, '米饭');
  assert.equal(parseFoodRecognition(JSON.stringify(legacy), { requirePortion: true }).ok, false);
});
