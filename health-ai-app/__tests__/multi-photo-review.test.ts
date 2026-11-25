import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { resolveMealReplacement } from '../src/application/replaceMealPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { authorizeJobs, queueMealCorrection, setPhotoTaskDescription, setMealType, updateMealDate } from '../src/infrastructure/persistence/mealRepository.ts';
import { listMealPhotos, resolveAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { pendingReplace } from '../src/infrastructure/persistence/replacePhotoRepository.ts';
import { loadFoodAttribution } from '../src/infrastructure/persistence/foodAttributionRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { makeEnv, openNodeDb, writeFakePhoto, TEST_KEY, VALID_RECOGNITION, okCompletion } from './helpers/nodeAdapters.ts';
import { prepareStartupState } from '../src/application/startupQueries.ts';
async function setup() {
  const env = await makeEnv(); const db = env.deps.db;
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const keyInstanceId = (await env.deps.keys.verifiedInstance())!;
  const input = { clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'meal.jpg'), captureSource: 'camera' as const, width: 320, height: 240 };
  const { mealId } = await submitPhoto(env.deps, { ...input, recognizeWithConsent: true }); await runPendingJobs(env.deps);
  const approve = async (id: string) => { await authorizeJobs(db, [id], keyInstanceId, ++env.clock.t, 'manual'); await runPendingJobs(env.deps); };
  const a = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'append' });
  await approve(a.jobId); await resolveAppend(db, mealId, a.jobId, [0], ++env.clock.t);
  const photos = await listMealPhotos(db, mealId);
  const revision = async () => (await db.getFirstAsync<{ revision: number }>('SELECT revision FROM meals WHERE id=?', [mealId]))!.revision;
  // Local correction of one existing photo; consent is granted at queue time.
  const correct = async (targetPhotoId: string, description = '本张说明', jobId = 'correct') => {
    await queueMealCorrection(db, { mealId, jobId, description, targetPhotoId, promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId });
    await runPendingJobs(env.deps);
    return jobId;
  };
  return { env, db, input, mealId, approve, photos, correct, revision, keyInstanceId };
}
test('multi-photo correction sends only the selected photo and its hint; duplicate-name unaffected nutrition preserved; one revision and complete origins', async () => {
  const { env, db, mealId, correct, revision, photos } = await setup();
  try {
    await db.runAsync('UPDATE meals SET user_description=? WHERE id=?', ['旧整餐说明不应发送', mealId]);
    const base = await revision(); const before = await loadFoodAttribution(db, mealId, base);
    const kept = before.foods.find(f => before.origins[f.id]!.sourcePhotoId === photos[1]!.id)!;
    await db.runAsync('UPDATE food_items SET kcal_low=111,kcal_high=999,intake_ratio=0.5,source_ref=?,uncertainty_notes=? WHERE id=?', ['custom-source', '["keep"]', kept.id]);
    const oldRow = (await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM food_items WHERE id=?', [kept.id]))!;
    const prepared: string[] = []; env.deps.prepareImage = async uri => { prepared.push(uri); return { base64: 'TkVX', sha256: '0'.repeat(64), width: 1, height: 1 }; };
    const jobId = await correct(photos[0]!.id, '本次纠正说明');
    assert.deepEqual(prepared, [env.deps.files.toUri(photos[0]!.relative_path)]); const request = JSON.stringify(env.calls.at(-1)!.body);
    assert.match(request, /本次纠正说明/); assert.doesNotMatch(request, /旧整餐说明不应发送/);
    assert.equal((env.calls.at(-1)!.body as { messages: { content: { type: string }[] }[] }).messages[1]!.content.filter(c => c.type === 'image_url').length, 1); assert.equal(await revision(), base);
    const preview = (await pendingReplace(db, mealId))!; assert.equal(preview.policy.defaultRemovedIds.length, 1); assert.equal(preview.oldFoods.length, 2);
    await setMealType(db, mealId, '晚餐', env.clock.t);
    await updateMealDate(db, mealId, { selectedDate: '2026-10-25', today: '2026-10-26', minDate: '2026-10-01', now: env.clock.t });
    await resolveMealReplacement(env.deps, mealId, jobId, true);
    assert.equal(await revision(), base + 1); await resolveMealReplacement(env.deps, mealId, jobId, true); assert.equal(await revision(), base + 1);
    const copied = (await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM food_items WHERE id=?', [`${jobId}:copy:${kept.id}`]))!;
    for (const k of ['display_name', 'intake_ratio', 'kcal_est', 'kcal_low', 'kcal_high', 'protein_g', 'fat_g', 'carbs_g', 'source_kind', 'source_ref', 'source_version', 'uncertainty_notes', 'source_photo_id', 'source_job_id', 'candidate_index']) assert.equal(copied[k], oldRow[k], k);
    const current = await loadFoodAttribution(db, mealId, base + 1); assert.equal(current.foods.length, 2);
    assert.equal(current.origins[copied.id as string]!.sourcePhotoId, photos[1]!.id);
    const meal = await db.getFirstAsync<{ meal_type: string; statistics_date: string; user_description: string }>('SELECT meal_type,statistics_date,user_description FROM meals WHERE id=?', [mealId]);
    assert.equal(meal!.meal_type, '晚餐'); assert.equal(meal!.statistics_date, '2026-10-25'); assert.equal(meal!.user_description, '旧整餐说明不应发送');
    assert.deepEqual(await listMealPhotos(db, mealId), photos);
  } finally { env.cleanup(); }
});
test('append ignores old whole-meal hint and preserves task/result extensions and all revision origins', async () => {
  const { env, db, input, mealId, approve, revision } = await setup();
  try {
    await db.runAsync('UPDATE meals SET user_description=? WHERE id=?', ['不发送旧说明', mealId]);
    const job = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'append2' });
    await setPhotoTaskDescription(db, job.jobId, '本次补拍', env.clock.t);
    await db.runAsync('UPDATE ai_jobs SET result_json=? WHERE id=?', [JSON.stringify({ task_description: '本次补拍', custom_extension: { retained: true } }), job.jobId]);
    await approve(job.jobId); const body = JSON.stringify(env.calls.at(-1)!.body); assert.match(body, /本次补拍/); assert.doesNotMatch(body, /不发送旧说明/);
    await resolveAppend(db, mealId, job.jobId, [0], env.clock.t);
    const result = JSON.parse((await db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [job.jobId]))!.result_json);
    assert.equal(result.custom_extension.retained, true); assert.equal(result.append_review.attributionSnapshot, undefined);
    assert.equal(Object.values((await loadFoodAttribution(db, mealId, await revision())).origins).every(o => !!o.sourcePhotoId && !!o.sourceJobId && o.candidateIndex >= 0), true);
  } finally { env.cleanup(); }
});
test('empty candidates selection requires explicit photo-only confirmation and overrides all removals', async () => {
  const { env, db, mealId, correct, photos, revision } = await setup();
  try {
    const base = await revision(); const before = await loadFoodAttribution(db, mealId, base);
    const jobId = await correct(photos[0]!.id);
    const selection = { removedFoodIds: before.foods.map(f => f.id), selectedIndices: [] };
    await assert.rejects(resolveMealReplacement(env.deps, mealId, jobId, true, selection), /明确确认/); assert.equal(await revision(), base);
    await resolveMealReplacement(env.deps, mealId, jobId, true, { ...selection, confirmPhotoOnly: true });
    const after = await loadFoodAttribution(db, mealId, base + 1); assert.equal(after.foods.length, before.foods.length);
    assert.deepEqual(after.foods.map(f => f.kcal_est), before.foods.map(f => f.kcal_est));
    assert.deepEqual(Object.values(after.origins), Object.values(before.origins));
    assert.equal((await loadDashboard(db, env.clock.t, 480)).total?.kcal, before.foods.reduce((sum, f) => sum + f.kcal_est, 0));
    assert.deepEqual(await listMealPhotos(db, mealId), photos);
  } finally { env.cleanup(); }
});
test('multi-photo correction explicitly selects one existing photo; preview and local adoption keep all photo files', async () => {
  const { env, db, mealId, photos, revision, keyInstanceId } = await setup();
  try {
    const base = await revision(); const args = { mealId, jobId: 'correct', description: '仅本张纠正', promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId };
    await assert.rejects(queueMealCorrection(db, args), /请选择/);
    await db.runAsync('UPDATE meals SET user_description=? WHERE id=?', ['整体说明保留', mealId]);
    await queueMealCorrection(db, { ...args, targetPhotoId: photos[1]!.id });
    const prepared: string[] = []; env.deps.prepareImage = async uri => { prepared.push(uri); return { base64: 'Qw==', sha256: '0'.repeat(64), width: 1, height: 1 }; };
    await runPendingJobs(env.deps); assert.deepEqual(prepared, [env.deps.files.toUri(photos[1]!.relative_path)]); assert.equal(await revision(), base);
    assert.doesNotMatch(JSON.stringify(env.calls.at(-1)!.body), /整体说明保留/);
    const preview = (await pendingReplace(db, mealId))!; assert.equal(preview.review.mode, 'correction'); assert.equal(preview.policy.defaultRemovedIds.length, 1);
    await resolveMealReplacement(env.deps, mealId, 'correct', true);
    assert.equal(await revision(), base + 1); assert.deepEqual(await listMealPhotos(db, mealId), photos);
    for (const p of photos) assert.equal(await env.deps.files.exists(p.relative_path), true);
    assert.equal((await loadFoodAttribution(db, mealId, base + 1)).foods.length, 2);
  } finally { env.cleanup(); }
});
for (const change of ['discard', 'revision', 'target', 'failure'] as const) test(`local correction ${change} preserves photos and previous nutrition`, async () => {
  const { env, db, mealId, photos, revision, keyInstanceId } = await setup();
  try {
    const base = await revision(); const before = await loadFoodAttribution(db, mealId, base);
    await queueMealCorrection(db, { mealId, jobId: 'correct', description: '本张说明', targetPhotoId: photos[0]!.id, promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId });
    env.setResponder(async () => {
      if (change === 'revision') await db.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [mealId]);
      if (change === 'target') await db.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [photos[0]!.id]);
      return change === 'failure' ? { status: 400, body: '{}' } : okCompletion(VALID_RECOGNITION);
    });
    await runPendingJobs(env.deps);
    if (change === 'discard' || change === 'failure') await resolveMealReplacement(env.deps, mealId, 'correct', false);
    for (const p of photos) assert.equal(await env.deps.files.exists(p.relative_path), true);
    assert.deepEqual((await loadFoodAttribution(db, mealId, base)).foods, before.foods);
  } finally { env.cleanup(); }
});
test('damaged recognition history does not affect explicit sources; same-name removal uses IDs', async () => {
  const { env, db, mealId, correct, photos, revision } = await setup();
  try {
    const base = await revision();
    await db.runAsync("UPDATE ai_jobs SET result_json='{broken' WHERE meal_id=?", [mealId]);
    const jobId = await correct(photos[0]!.id);
    const p = (await pendingReplace(db, mealId))!; assert.equal(p.policy.defaultRemovedIds.length, 1);
    assert.equal(p.oldFoods[0]!.display_name, p.oldFoods[1]!.display_name);
    await resolveMealReplacement(env.deps, mealId, jobId, true, { removedFoodIds: [p.oldFoods[0]!.id], selectedIndices: [0] });
    const after = await loadFoodAttribution(db, mealId, base + 1); assert.equal(after.foods.length, 2);
    assert.equal(after.origins[`${jobId}:copy:${p.oldFoods[1]!.id}`]!.sourcePhotoId, p.oldFoods[1]!.source_photo_id);
  } finally { env.cleanup(); }
});
test('append default sends no old whole-meal description', async () => {
  const { env, db, mealId, approve, input } = await setup();
  try {
    await db.runAsync('UPDATE meals SET user_description=? WHERE id=?', ['绝不发送的整体说明', mealId]);
    const job = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'no-hint' });
    await approve(job.jobId); assert.doesNotMatch(JSON.stringify(env.calls.at(-1)!.body), /绝不发送的整体说明|用户补充线索/);
  } finally { env.cleanup(); }
});
test('multi-photo adoption rollback includes review snapshot, foods, revision and both photo files', async () => {
  const { env, db, mealId, correct, photos, revision } = await setup();
  try {
    const job = { jobId: await correct(photos[0]!.id) };
    const base = await revision(); const before = await loadFoodAttribution(db, mealId, base);
    const preview = (await pendingReplace(db, mealId))!;
    const jobBefore = await db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE id=?', [job.jobId]);
    const photosBefore = await db.getAllAsync('SELECT * FROM meal_photos WHERE meal_id=?', [mealId]);
    const transact = db.transaction;
    db.transaction = task => transact(tx => task({ ...tx, runAsync: async (sql, params) => {
      if (sql.startsWith('UPDATE ai_jobs SET result_json=')) throw new Error('snapshot write failed'); return tx.runAsync(sql, params);
    } }));
    await assert.rejects(resolveMealReplacement(env.deps, mealId, job.jobId, true), /snapshot write failed/);
    db.transaction = transact;
    assert.equal(await revision(), base); assert.deepEqual(await loadFoodAttribution(db, mealId, base), before);
    assert.deepEqual(await db.getFirstAsync('SELECT result_json FROM ai_jobs WHERE id=?', [job.jobId]), jobBefore);
    assert.deepEqual(await db.getAllAsync('SELECT * FROM meal_photos WHERE meal_id=?', [mealId]), photosBefore);
    assert.equal(await env.deps.files.exists(preview.path), true);
    for (const p of await listMealPhotos(db, mealId)) assert.equal(await env.deps.files.exists(p.relative_path), true);
  } finally { env.cleanup(); }
});
for (const change of ['revision', 'target'] as const) test(`multi-photo preview rejects changed ${change}`, async () => {
  const { env, db, mealId, correct, photos, revision } = await setup();
  try {
    const jobId = await correct(photos[0]!.id); const base = await revision();
    if (change === 'revision') await db.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [mealId]);
    else await db.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [photos[0]!.id]);
    await assert.rejects(resolveMealReplacement(env.deps, mealId, jobId, true), /已变化/);
    assert.equal((await loadFoodAttribution(db, mealId, base)).foods.length, 2);
  } finally { env.cleanup(); }
});
test('multi-photo correction never falls back to whole-meal overwrite when another photo is missing', async () => {
  const { env, db, mealId, photos, keyInstanceId, revision } = await setup();
  try {
    await db.runAsync("UPDATE meal_photos SET status='missing' WHERE id=?", [photos[0]!.id]);
    const args = { mealId, jobId: 'correct-missing', description: '单张纠正', promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId };
    await assert.rejects(queueMealCorrection(db, args), /请选择/);
    await queueMealCorrection(db, { ...args, targetPhotoId: photos[1]!.id });
    const base = await revision(); await runPendingJobs(env.deps); assert.equal(await revision(), base);
    assert.equal((await pendingReplace(db, mealId))!.review.mode, 'correction');
  } finally { env.cleanup(); }
});

test('partial append and local correction preserve original candidate indices through repeated copies', async () => {
  const { env, db, input, mealId, approve, correct, revision, photos } = await setup();
  try {
    const result = JSON.parse(VALID_RECOGNITION);
    result.food_items = [0, 1, 2].map(i => ({ ...result.food_items[0], display_name: `菜${i}`, kcal: 100 + i,
      portion: { ...(result.food_items[0].portion as Record<string, unknown>), group: `g${i}` } }));
    env.setResponder(async () => okCompletion(JSON.stringify(result)));
    const append = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'partial' });
    await approve(append.jobId); await resolveAppend(db, mealId, append.jobId, [2], env.clock.t);
    const source = (await loadFoodAttribution(db, mealId, await revision())).origins[`${append.jobId}:2`]!;
    assert.equal(source.candidateIndex, 2); assert.equal(source.sourceJobId, append.jobId);
    const replace = { jobId: await correct(photos[0]!.id, '本张说明', 'partial-correct') };
    await resolveMealReplacement(env.deps, mealId, replace.jobId, true, { selectedIndices: [1], removedFoodIds: [] });
    const current = await loadFoodAttribution(db, mealId, await revision());
    assert.equal(current.origins[`${replace.jobId}:1`]!.candidateIndex, 1);
    assert.deepEqual(current.origins[`${replace.jobId}:copy:${append.jobId}:2`], source);
    for (const job of await db.getAllAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE result_json IS NOT NULL')) assert.doesNotMatch(job.result_json, /attributionSnapshot/);
  } finally { env.cleanup(); }
});

test('App 模式：加照片识别完成后食物直接并入，不留待确认；旧的待确认在启动时并入', async () => {
  const { acceptAllPendingAppends, pendingAppend } = await import('../src/infrastructure/persistence/appendPhotoRepository.ts');
  const env = await makeEnv(); const db = env.deps.db;
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const keyInstanceId = (await env.deps.keys.verifiedInstance())!;
  const input = { clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'meal.jpg'), captureSource: 'camera' as const, width: 320, height: 240 };
  const { mealId } = await submitPhoto(env.deps, { ...input, recognizeWithConsent: true });
  await runPendingJobs(env.deps, { acceptAppendFoods: true });
  const foods = async () => (await db.getAllAsync<{ id: string }>("SELECT id FROM food_items WHERE meal_id=? AND status='active'", [mealId])).length;
  const before = await foods();
  assert.ok(before > 0);
  const auto = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'auto' });
  await authorizeJobs(db, [auto.jobId], keyInstanceId, ++env.clock.t, 'manual');
  await runPendingJobs(env.deps, { acceptAppendFoods: true });
  assert.equal(await pendingAppend(db, mealId), null);
  const added = await foods() - before;
  assert.ok(added > 0, '新照片的食物已并入');
  assert.deepEqual((await loadDashboard(db, env.clock.t, 480)).meals[0]?.names, ['米饭', '米饭']);
  // 关掉选项（旧行为）仍留待确认；启动时一次性并入。
  const legacy = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'legacy' });
  await authorizeJobs(db, [legacy.jobId], keyInstanceId, ++env.clock.t, 'manual');
  await runPendingJobs(env.deps);
  assert.equal((await pendingAppend(db, mealId))?.jobId, legacy.jobId);
  assert.equal(await acceptAllPendingAppends(db, ++env.clock.t), 1);
  assert.equal(await pendingAppend(db, mealId), null);
  assert.equal(await foods(), before + 2 * added);
  const reopened = await openNodeDb(env.dbPath);
  try {
    await prepareStartupState({ ...env.deps, db: reopened.db });
    await prepareStartupState({ ...env.deps, db: reopened.db });
    assert.equal(await acceptAllPendingAppends(reopened.db, ++env.clock.t), 0);
    assert.deepEqual((await loadDashboard(reopened.db, env.clock.t, 480)).meals[0]?.names, ['米饭', '米饭', '米饭']);
  } finally {
    reopened.close();
    env.cleanup();
  }
});
