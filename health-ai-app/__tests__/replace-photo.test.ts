import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceMealPhoto, resolveMealReplacement } from '../src/application/replaceMealPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { deleteMeal, startupRecovery } from '../src/application/keyAndMaintenance.ts';
import { authorizeJobs, countMealPhotos, findMealRecord, listActiveMeals, queueMealCorrection, setKeyPauseReason, setMealType, updateMealDate } from '../src/infrastructure/persistence/mealRepository.ts';
import { listMealPhotos, resolveAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { pendingReplace } from '../src/infrastructure/persistence/replacePhotoRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { TEST_KEY, VALID_RECOGNITION, makeEnv, okCompletion, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function setup() {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
  const input = { clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'old.jpg'), captureSource: 'camera' as const, width: 320, height: 240 };
  const { mealId } = await submitPhoto(env.deps, { ...input, recognizeWithConsent: true });
  await runPendingJobs(env.deps);
  const old = (await findMealRecord(env.deps.db, mealId))!;
  env.clock.t++;
  const next = { ...input, sourceUri: await writeFakePhoto(env.srcDir, 'new.jpg'), clientOpId: 'replace', mealId, targetPhotoId: old.photo_id };
  const approve = async (id: string) => authorizeJobs(env.deps.db, [id], (await env.deps.keys.verifiedInstance())!, env.clock.t, 'manual');
  const snapshot = async () => ({ meal: await env.deps.db.getFirstAsync('SELECT revision,captured_at_utc,statistics_date,meal_type FROM meals WHERE id=?', [mealId]),
    foods: await env.deps.db.getAllAsync("SELECT * FROM food_items WHERE meal_id=? AND status='active' ORDER BY id", [mealId]) });
  return { env, input, next, mealId, old, approve, snapshot };
}

test('single replacement keeps meal identity and official cover; separate consent, single new image, preview, atomic adoption once', async () => {
  const { env, next, mealId, old, approve, snapshot } = await setup();
  try {
    const db = env.deps.db;
    const base = await snapshot();
    const [a, b] = await Promise.all([replaceMealPhoto(env.deps, next), replaceMealPhoto(env.deps, next)]);
    assert.equal(a.jobId, b.jobId); assert.equal(b.created, false);
    assert.equal((await db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM meals'))!.n, 1);
    assert.equal(await countMealPhotos(db, mealId), 1);
    assert.equal((await listMealPhotos(db, mealId))[0]!.id, old.photo_id);
    assert.equal((await findMealRecord(db, mealId))!.relative_path, old.relative_path);
    assert.equal((await listActiveMeals(db))[0]!.relative_path, old.relative_path);
    assert.equal((await loadDashboard(db, env.clock.t, 480)).meals[0]!.photoPath, old.relative_path);
    assert.equal(await db.getFirstAsync('SELECT * FROM job_cost_consents WHERE job_id=?', [a.jobId]), null);
    await runPendingJobs(env.deps); assert.equal(env.calls.length, 1);
    const candidate = (await pendingReplace(db, mealId))!;
    await startupRecovery(env.deps); assert.equal(await env.deps.files.exists(candidate.path), true);
    const prepared: string[] = [];
    env.deps.prepareImage = async uri => { prepared.push(uri); return { base64: 'TkVX', width: 10, height: 10 }; };
    const result = JSON.parse(VALID_RECOGNITION); result.food_items[0].display_name = '鸡蛋'; result.food_items[0].kcal = 80;
    env.setResponder(async () => okCompletion(JSON.stringify(result)));
    await approve(a.jobId); await runPendingJobs(env.deps);
    assert.deepEqual(prepared, [env.deps.files.toUri(candidate.path)]);
    const body = env.calls[1]!.body as { messages: { content: { type: string }[] }[] };
    assert.equal(body.messages[1]!.content.filter(c => c.type === 'image_url').length, 1);
    assert.equal((await pendingReplace(db, mealId))!.foods![0]!.display_name, '鸡蛋');
    assert.deepEqual(await snapshot(), base);
    assert.equal(await env.deps.files.exists(old.relative_path), true);
    await resolveMealReplacement(env.deps, mealId, a.jobId, true);
    assert.equal((await findMealRecord(db, mealId))!.revision, old.revision + 1);
    assert.equal((await listMealPhotos(db, mealId))[0]!.relative_path, candidate.path);
    assert.equal((await db.getFirstAsync<{ status: string }>('SELECT status FROM meal_photos WHERE id=?', [old.photo_id]))!.status, 'deleted');
    assert.equal(await env.deps.files.exists(old.relative_path), false);
    const dash = await loadDashboard(db, env.clock.t, 480);
    assert.deepEqual(dash.meals[0]!.names, ['鸡蛋']); assert.equal(dash.total!.kcal, 80);
    assert.equal(dash.meals[0]!.photoPath, candidate.path);
    await assert.rejects(resolveMealReplacement(env.deps, mealId, a.jobId, true), /已变化/);
    await assert.rejects(resolveMealReplacement(env.deps, mealId, a.jobId, false), /已变化/);
    assert.equal((await replaceMealPhoto(env.deps, next)).created, false);
  } finally { env.cleanup(); }
});

for (const stage of ['queued', 'completed', 'failed_final', 'processing']) test(`discard ${stage} candidate cleans only new photo and cancels job`, async () => {
  const { env, next, old, mealId, approve, snapshot } = await setup();
  try {
    const base = await snapshot(); const add = await replaceMealPhoto(env.deps, next);
    if (stage === 'completed') { await approve(add.jobId); await runPendingJobs(env.deps); }
    else await env.deps.db.runAsync('UPDATE ai_jobs SET state=? WHERE id=?', [stage, add.jobId]);
    const path = (await pendingReplace(env.deps.db, mealId))!.path;
    await resolveMealReplacement(env.deps, mealId, add.jobId, false);
    assert.deepEqual(await snapshot(), base);
    assert.equal(await env.deps.files.exists(path), false); assert.equal(await env.deps.files.exists(old.relative_path), true);
    assert.equal(await pendingReplace(env.deps.db, mealId), null);
    await runPendingJobs(env.deps); assert.equal(env.calls.length, stage === 'completed' ? 2 : 1);
    await assert.rejects(approve(add.jobId), /任务已变化/);
  } finally { env.cleanup(); }
});

for (const bad of ['unreliable', 'empty', 'http', 'parse']) test(`${bad} preserves original photo/result/revision; candidate retry via existing consent flow`, async () => {
  const { env, next, old, mealId, approve, snapshot } = await setup();
  try {
    const base = await snapshot(); const add = await replaceMealPhoto(env.deps, next);
    const result = JSON.parse(VALID_RECOGNITION);
    if (bad === 'unreliable') result.unreliable_image = true;
    if (bad === 'empty') result.food_items = [];
    env.setResponder(async () => bad === 'http' ? { status: 400, body: '{}' } : okCompletion(bad === 'parse' ? '{bad' : JSON.stringify(result)));
    await approve(add.jobId); assert.equal((await runPendingJobs(env.deps)).failed, 1);
    assert.deepEqual(await snapshot(), base);
    assert.equal((await listMealPhotos(env.deps.db, mealId))[0]!.id, old.photo_id);
    assert.equal((await findMealRecord(env.deps.db, mealId))!.result_json, old.result_json);
    assert.equal((await pendingReplace(env.deps.db, mealId))!.foods, null);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    await approve(add.jobId); await runPendingJobs(env.deps);
    assert.ok((await pendingReplace(env.deps.db, mealId))!.foods);
  } finally { env.cleanup(); }
});

test('no key / pause / cancel consent never sends or inherits original consent', async () => {
  const { env, next, mealId } = await setup();
  try {
    await env.deps.keys.remove(); const add = await replaceMealPhoto(env.deps, next);
    await runPendingJobs(env.deps); assert.equal(env.calls.length, 1);
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    await setKeyPauseReason(env.deps.db, 'auth'); await runPendingJobs(env.deps); assert.equal(env.calls.length, 1);
    await setKeyPauseReason(env.deps.db, null); await runPendingJobs(env.deps); assert.equal(env.calls.length, 1);
    assert.equal(await env.deps.db.getFirstAsync('SELECT * FROM job_cost_consents WHERE job_id=?', [add.jobId]), null);
    assert.equal((await pendingReplace(env.deps.db, mealId))!.state, 'queued');
  } finally { env.cleanup(); }
});

test('multi-photo meals reject replacement and clean newly persisted file; append still works after accepted replacement', async () => {
  const { env, next, input, mealId, approve } = await setup();
  try {
    const r = await replaceMealPhoto(env.deps, next); await approve(r.jobId); await runPendingJobs(env.deps); await resolveMealReplacement(env.deps, mealId, r.jobId, true);
    const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'append' });
    await approve(add.jobId); await runPendingJobs(env.deps); await resolveAppend(env.deps.db, mealId, add.jobId, [0], env.clock.t);
    const files = await env.deps.files.listPhotos();
    await assert.rejects(replaceMealPhoto(env.deps, { ...next, clientOpId: 'multi' }), /多张照片的餐暂不支持换图/);
    assert.deepEqual(await env.deps.files.listPhotos(), files);
  } finally { env.cleanup(); }
});

for (const stage of ['queued', 'processing', 'retry_wait', 'completed', 'failed_final']) test(`replacement ${stage} mutually excludes append/replacement/correction`, async () => {
  const { env, next, input, mealId, approve } = await setup();
  try {
    const add = await replaceMealPhoto(env.deps, next);
    if (stage === 'completed') { await approve(add.jobId); await runPendingJobs(env.deps); }
    else await env.deps.db.runAsync('UPDATE ai_jobs SET state=? WHERE id=?', [stage, add.jobId]);
    const files = await env.deps.files.listPhotos();
    await assert.rejects(appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'blocked' }), /正在识别|先确认或放弃/);
    await assert.rejects(replaceMealPhoto(env.deps, { ...next, clientOpId: 'blocked' }), /正在识别|先确认或放弃/);
    await assert.rejects(queueMealCorrection(env.deps.db, { mealId, jobId: 'correction', description: '鸡蛋', promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: (await env.deps.keys.verifiedInstance())! }), /正在识别|先确认或放弃/);
    assert.deepEqual(await env.deps.files.listPhotos(), files);
  } finally { env.cleanup(); }
});

for (const change of ['revision', 'target', 'deleted']) test(`late ${change} result discarded and candidate file cleaned`, async () => {
  const { env, next, mealId, old, approve } = await setup();
  try {
    const add = await replaceMealPhoto(env.deps, next); const path = (await pendingReplace(env.deps.db, mealId))!.path;
    env.setResponder(async () => {
      if (change === 'revision') await env.deps.db.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [mealId]);
      if (change === 'target') await env.deps.db.runAsync("UPDATE meal_photos SET status='deleted' WHERE id=?", [old.photo_id]);
      if (change === 'deleted') await deleteMeal(env.deps, mealId);
      return okCompletion(VALID_RECOGNITION);
    });
    await approve(add.jobId); await runPendingJobs(env.deps);
    assert.equal(await env.deps.files.exists(path), false);
    assert.equal(await pendingReplace(env.deps.db, mealId), null);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>("SELECT count(*) n FROM food_items WHERE meal_id=? AND status='active'", [mealId]))!.n, 1);
  } finally { env.cleanup(); }
});

test('adoption transaction rollback preserves both files and old snapshot; stale preview is discarded', async () => {
  const { env, next, mealId, old, approve, snapshot } = await setup();
  try {
    const add = await replaceMealPhoto(env.deps, next); await approve(add.jobId); await runPendingJobs(env.deps);
    const base = await snapshot(); const path = (await pendingReplace(env.deps.db, mealId))!.path;
    const transaction = env.deps.db.transaction;
    env.deps.db.transaction = task => transaction(tx => task({ ...tx, runAsync: async (sql, params) => {
      if (sql.includes('INSERT INTO food_items')) throw new Error('disk full'); return tx.runAsync(sql, params);
    } }));
    await assert.rejects(resolveMealReplacement(env.deps, mealId, add.jobId, true), /disk full/);
    env.deps.db.transaction = transaction;
    assert.deepEqual(await snapshot(), base); assert.equal(await env.deps.files.exists(old.relative_path), true); assert.equal(await env.deps.files.exists(path), true);
    await env.deps.db.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [mealId]);
    await assert.rejects(resolveMealReplacement(env.deps, mealId, add.jobId, true), /已变化/);
    assert.equal(await env.deps.files.exists(path), false); assert.equal(await env.deps.files.exists(old.relative_path), true);
  } finally { env.cleanup(); }
});

test('deleted during persist rejects and cleans candidate; original target must match', async () => {
  const { env, next, mealId } = await setup();
  try {
    await assert.rejects(replaceMealPhoto(env.deps, { ...next, targetPhotoId: 'other' }), /目标照片/);
    const move = env.deps.files.move;
    env.deps.files.move = async (from, to) => { await move(from, to); await deleteMeal(env.deps, mealId); };
    await assert.rejects(replaceMealPhoto(env.deps, next), /记录已删除/);
    assert.deepEqual(await env.deps.files.listPhotos(), []);
  } finally { env.cleanup(); }
});

test('completion slot and date edits preserve replacement target and adoption keeps edited metadata', async () => {
  const { env, next, mealId, approve } = await setup();
  try {
    const record = (await findMealRecord(env.deps.db, mealId))!;
    const add = await replaceMealPhoto(env.deps, next);
    await setMealType(env.deps.db, mealId, '晚餐', env.clock.t);
    await updateMealDate(env.deps.db, mealId, { selectedDate: record.statistics_date, today: record.statistics_date, minDate: record.statistics_date, now: env.clock.t });
    await approve(add.jobId); await runPendingJobs(env.deps); await resolveMealReplacement(env.deps, mealId, add.jobId, true);
    const after = (await findMealRecord(env.deps.db, mealId))!;
    assert.equal(after.meal_type, '晚餐'); assert.equal(after.statistics_date, record.statistics_date);
  } finally { env.cleanup(); }
});

for (const kind of ['append_pending', 'correction', 'append_running']) test(`${kind} rejects replacement transactionally`, async () => {
  const { env, next, input, mealId, approve } = await setup();
  try {
    if (kind === 'correction') await queueMealCorrection(env.deps.db, { mealId, jobId: 'correction', description: '米饭', promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: (await env.deps.keys.verifiedInstance())! });
    else {
      const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: kind });
      if (kind === 'append_pending') { await approve(add.jobId); await runPendingJobs(env.deps); }
    }
    const files = await env.deps.files.listPhotos();
    await assert.rejects(replaceMealPhoto(env.deps, next), /正在识别|先确认或放弃/);
    assert.deepEqual(await env.deps.files.listPhotos(), files);
  } finally { env.cleanup(); }
});

test('automatic retry budget for replacement stops after three requests and preserves old nutrition', async () => {
  const { env, next, mealId, approve, snapshot } = await setup();
  try {
    const base = await snapshot(); const add = await replaceMealPhoto(env.deps, next); await approve(add.jobId);
    env.setResponder(async () => ({ status: 500, body: '{}' }));
    for (let i = 0; i < 4; i++) { await runPendingJobs(env.deps); env.clock.t += 600_000; }
    assert.equal(env.calls.length, 4); // original + three authorized requests
    assert.deepEqual(await snapshot(), base);
    assert.equal((await env.deps.db.getFirstAsync<{ remaining_requests: number }>('SELECT remaining_requests FROM job_cost_consents WHERE job_id=?', [add.jobId]))!.remaining_requests, 0);
    assert.equal((await pendingReplace(env.deps.db, mealId))!.foods, null);
  } finally { env.cleanup(); }
});

test('discard while transport is in flight ignores late success and retains original snapshot', async () => {
  const { env, next, mealId, old, approve, snapshot } = await setup();
  try {
    const base = await snapshot(); const add = await replaceMealPhoto(env.deps, next); await approve(add.jobId);
    env.setResponder(async () => { await resolveMealReplacement(env.deps, mealId, add.jobId, false); return okCompletion(VALID_RECOGNITION); });
    await runPendingJobs(env.deps);
    assert.deepEqual(await snapshot(), base); assert.equal(await env.deps.files.exists(old.relative_path), true);
    assert.equal(await pendingReplace(env.deps.db, mealId), null);
  } finally { env.cleanup(); }
});

for (const response of ['unreliable', 'empty', 'parse', 'http']) test(`stale ${response} result also discards candidate`, async () => {
  const { env, next, mealId, approve } = await setup();
  try {
    const add = await replaceMealPhoto(env.deps, next); const path = (await pendingReplace(env.deps.db, mealId))!.path;
    env.setResponder(async () => {
      await env.deps.db.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [mealId]);
      const result = JSON.parse(VALID_RECOGNITION);
      if (response === 'unreliable') result.unreliable_image = true;
      if (response === 'empty') result.food_items = [];
      return response === 'http' ? { status: 400, body: '{}' } : okCompletion(response === 'parse' ? '{bad' : JSON.stringify(result));
    });
    await approve(add.jobId); assert.equal((await runPendingJobs(env.deps)).discarded, 1);
    assert.equal(await pendingReplace(env.deps.db, mealId), null); assert.equal(await env.deps.files.exists(path), false);
  } finally { env.cleanup(); }
});

test('missing candidate file cannot replace old photo; discard still works; replay after deletion rejects', async () => {
  const { env, next, mealId, old, approve, snapshot } = await setup();
  try {
    const base = await snapshot(); const add = await replaceMealPhoto(env.deps, next); await approve(add.jobId); await runPendingJobs(env.deps);
    const path = (await pendingReplace(env.deps.db, mealId))!.path; await env.deps.files.remove(path);
    await assert.rejects(resolveMealReplacement(env.deps, mealId, add.jobId, true), /候选照片不可用/);
    assert.deepEqual(await snapshot(), base); assert.equal(await env.deps.files.exists(old.relative_path), true);
    await resolveMealReplacement(env.deps, mealId, add.jobId, false);
    await deleteMeal(env.deps, mealId); await assert.rejects(replaceMealPhoto(env.deps, next), /记录已删除/);
  } finally { env.cleanup(); }
});

test('discard restores completed status even if original meal has no nutrition snapshot', async () => {
  const { env, next, mealId, approve } = await setup();
  try {
    await env.deps.db.runAsync("UPDATE food_items SET status='deleted' WHERE meal_id=?", [mealId]);
    const add = await replaceMealPhoto(env.deps, next); await approve(add.jobId); await runPendingJobs(env.deps);
    await resolveMealReplacement(env.deps, mealId, add.jobId, false);
    assert.equal((await findMealRecord(env.deps.db, mealId))!.meal_status, 'completed');
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).meals.length, 1);
    assert.equal((await listMealPhotos(env.deps.db, mealId)).length, 1);
  } finally { env.cleanup(); }
});
