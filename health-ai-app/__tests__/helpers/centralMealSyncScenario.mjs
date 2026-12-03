import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

// Load the device's own checkout, including its SQLite adapter and sync repository.
const [checkout, stage] = process.argv.slice(2);
const load = path => import(pathToFileURL(resolve(checkout, path)).href);
const { makeEnv, okCompletion, VALID_RECOGNITION, writeFakePhoto } = await load('__tests__/helpers/nodeAdapters.ts');
const { recognizeLatestPhoto } = await load('__tests__/helpers/explicitRecognition.ts');
const { createMealEditing } = await load('src/application/mealEditing.ts');
const { recognitionFromRow } = await load('src/application/recognitionResult.ts');
const { submitPhoto } = await load('src/application/submitPhoto.ts');
const { loadDashboard } = await load('src/infrastructure/persistence/dashboardRepository.ts');
const { applyRemoteRecord, initializeSyncState, serializeDirtyOutbox, withRemoteApplyGuard } =
  await load('src/infrastructure/persistence/cloudSyncRepository.ts');

const interactive = ['seed-v2-quarter-writeback', 'seed-v2-quarter-origin', 'legacy-v22-photo-writeback',
  'skip-photo-replacement-version'].includes(stage);
const stdin = interactive ? createInterface({ input: process.stdin, crlfDelay: Infinity }) : null;
const messages = stdin?.[Symbol.asyncIterator]();
async function nextMessage() {
  const next = await messages.next();
  assert.equal(next.done, false);
  return JSON.parse(next.value);
}
const input = interactive ? await nextMessage() : JSON.parse(readFileSync(0, 'utf8'));
const emit = value => process.stdout.write(JSON.stringify(value) + '\n');
const env = await makeEnv();
const { db } = env.deps;
const editing = createMealEditing(env.deps);
env.deps.newId = randomUUID;

async function readMeal(mealId) {
  const { meal, record } = await editing.readRecordView(mealId);
  const tz = env.deps.tzOffsetMin();
  const dashboard = await loadDashboard(db, env.clock.t, tz, input.dateEdit?.selectedDate);
  const view = { names: meal?.names ?? [], kcal: meal?.nutrition?.kcal ?? null, dayKcal: dashboard.total?.kcal ?? null,
    labels: recognitionFromRow(record)?.central_meal ?? null };
  if (!input.dateEdit) return view;
  const originalDay = await loadDashboard(db, env.clock.t, tz, input.dateEdit.today);
  return { ...view, statisticsDate: record?.statistics_date, capturedAtUtc: record?.captured_at_utc,
    oldDayKcal: originalDay.total?.kcal ?? null, oldDayHasMeal: originalDay.meals.some(item => item.id === mealId) };
}

async function apply(record) {
  let changed = false;
  await db.transaction(tx => withRemoteApplyGuard(tx, async () => {
    changed = await applyRemoteRecord(tx, record, env.clock.t);
  }));
  return changed;
}

async function outgoing() {
  await serializeDirtyOutbox(db, env.clock.t);
  const row = await db.getFirstAsync(`SELECT o.*,v.revision AS base_revision FROM sync_outbox o
    LEFT JOIN sync_entity_versions v ON v.entity_type=o.entity_type AND v.entity_id=o.entity_id
    WHERE o.entity_type='meal' AND o.state='pending' AND o.payload_json IS NOT NULL`);
  assert.ok(row);
  return { operation_id: row.operation_id, entity_type: row.entity_type, entity_id: row.entity_id,
    base_revision: row.base_revision ?? 0, schema_version: row.schema_version,
    deleted: !!row.deleted, payload: JSON.parse(row.payload_json) };
}

async function editAfterReplacement(mealId, replacement, slot, dateEdit) {
  assert.equal(await apply(replacement), true);
  const after = await readMeal(mealId);
  const repeated = await apply(replacement);
  const afterRepeat = await readMeal(mealId);
  const photo = await db.getFirstAsync('SELECT id,sha256,status,relative_path FROM meal_photos WHERE meal_id=?', [mealId]);
  let edited;
  if (dateEdit) {
    await editing.updateDate({ mealId, ...dateEdit });
    edited = await readMeal(mealId);
  } else {
    await editing.updateType({ mealId, slot });
  }
  return { after, repeated, afterRepeat, photo, edited, operation: await outgoing() };
}

try {
  await initializeSyncState(db, { ownerUserId: input.owner, datasetId: stage, deviceId: stage }, env.clock.t);
  if (stage.startsWith('seed')) {
    env.enableAi();
    const details = stage.startsWith('seed-v2')
      ? { format: 'central-meal-v2', analysis: '米饭、主菜和蔬菜分区摆放在同一个餐盒里。' }
      : { format: 'central-meal-v1', ingredients: ['鸡肉', '西兰花'] };
    const central = JSON.stringify({ ...details, meal_name: '鸡肉便当', dishes: ['米饭', '鸡肉', '西兰花'],
      grams: 440, kcal: 560, carbs_g: 72, fat_g: 16, protein_g: 32 });
    env.setResponder(async () => okCompletion(stage === 'seed-legacy' ? VALID_RECOGNITION : central));
    const { mealId, photoId, jobId } = await submitPhoto(env.deps, { clientOpId: randomUUID(),
      sourceUri: input.photo?.path ?? await writeFakePhoto(env.srcDir, 'bento.jpg'), captureSource: 'library',
      width: input.photo?.width ?? 320, height: input.photo?.height ?? 240 });
    if (input.initialMealType) await editing.updateType({ mealId, slot: input.initialMealType });
    assert.equal((await recognizeLatestPhoto(env.deps)).completed, 1);
    assert.equal(env.calls.length, 1);
    const whole = await readMeal(mealId);
    const quarter = stage.startsWith('seed-v2-quarter');
    await editing.updatePhotoIntake({ mealId, photoId, ratio: quarter ? 0.25 : 0.5 });
    const scaled = await readMeal(mealId);
    const operation = await outgoing();
    if (quarter) {
      const result = await db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE meal_id=?', [mealId]);
      assert.equal(JSON.parse(result.result_json).raw_response, central);
      assert.doesNotMatch(JSON.stringify(operation.payload), /"(raw_response|result_json)"/);
      emit({ whole, quarter: scaled, operation });
      if (stage === 'seed-v2-quarter-origin') {
        await nextMessage();
        const job = await db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE id=?', [jobId]);
        const photo = await db.getFirstAsync('SELECT relative_path FROM meal_photos WHERE id=?', [photoId]);
        emit({ rawRetained: JSON.parse(job.result_json).raw_response === central,
          localFileSha: await env.deps.files.sha256(photo.relative_path), recognitionCalls: env.calls.length });
      } else if (interactive) {
        const { first, replacement } = await nextMessage();
        // The initial outbox was acknowledged by the isolated sync service.
        await db.runAsync('DELETE FROM sync_outbox WHERE operation_id=?', [operation.operation_id]);
        assert.equal(await apply(first), true);
        const firstLocal = await readMeal(mealId);
        const updated = await editAfterReplacement(mealId, replacement, '晚餐');
        const job = await db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE id=?', [jobId]);
        emit({ ...updated, first: firstLocal, rawRetained: JSON.parse(job.result_json).raw_response === central,
          localFileSha: await env.deps.files.sha256(updated.photo.relative_path), recognitionCalls: env.calls.length });
      }
    } else {
      emit({ whole, half: scaled, operation });
    }
  } else {
    const [record] = input.records;
    assert.equal(await db.getFirstAsync('SELECT 1 FROM meals'), null);
    assert.equal(await apply(record), true);
    const mealId = record.entity_id;
    const first = await readMeal(mealId);
    if (stage === 'legacy-v22-photo-writeback') {
      const { MealPhotoCloud } = await load('src/application/mealPhotoCloud.ts');
      const schema = await db.getFirstAsync('SELECT max(version) AS version FROM schema_migrations');
      assert.equal(schema.version, 22);
      await db.runAsync('UPDATE sync_state SET generation=1,bootstrap_complete=1 WHERE id=1');
      const photoId = record.payload.photos[0].id;
      const cloud = new MealPhotoCloud({ ...env.deps, ownerCurrent: () => true, authorized: async (path, body) => {
        emit({ event: 'sync_request', path, body });
        return await nextMessage();
      } });
      try {
        assert.equal(await cloud.restore(photoId), true);
        const photo = await db.getFirstAsync('SELECT id,sha256,status,relative_path FROM meal_photos WHERE id=?', [photoId]);
        emit({ schemaVersion: schema.version, downloaded: photo, localFileSha: await env.deps.files.sha256(photo.relative_path), first });
        const { replacement } = await nextMessage();
        const edited = await editAfterReplacement(mealId, replacement, '晚餐', input.dateEdit);
        emit({ ...edited, localFileSha: await env.deps.files.sha256(edited.photo.relative_path), recognitionCalls: env.calls.length });
      } finally {
        await cloud.close();
      }
    } else if (stage === 'legacy') {
      await editing.updatePhotoIntake({ mealId, photoId: record.payload.photos[0].id, ratio: 0.25 });
      emit({ half: first, quarter: await readMeal(mealId), operation: await outgoing() });
    } else if (stage === 'photo-replacement' || stage === 'skip-photo-replacement-version') {
      let [, replacement] = input.records;
      if (interactive) {
        const schema = await db.getFirstAsync('SELECT max(version) AS version FROM schema_migrations');
        emit({ first, revision: record.revision, schemaVersion: schema.version });
        ({ replacement } = await nextMessage());
      }
      const slot = stage === 'photo-replacement' ? '晚餐' : '早餐';
      emit({ first, ...await editAfterReplacement(mealId, replacement, slot) });
    } else {
      const repeated = await apply(record);
      const afterRepeat = await readMeal(mealId);
      emit({ first, repeated, afterRepeat, recognitionCalls: env.calls.length });
    }
  }
} finally {
  stdin?.close();
  env.cleanup();
}
