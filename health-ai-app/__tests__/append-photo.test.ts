import test from 'node:test';
import assert from 'node:assert/strict';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { createMealDetailReader } from '../src/application/mealDetail.ts';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { authorizeJobs, completeJob, findMealRecord, queueMealCorrection, setKeyPauseReason, markDeliveryUncertain } from '../src/infrastructure/persistence/mealRepository.ts';
import { listMealPhotos, pendingAppend, resolveAppend } from '../src/infrastructure/persistence/appendPhotoRepository.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { TEST_KEY, VALID_RECOGNITION, makeEnv, okCompletion, writeFakePhoto } from './helpers/nodeAdapters.ts';

async function setup(key = true) {
  const env = await makeEnv();
  if (key) { await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t); }
  const input = { clientOpId: 'original', sourceUri: await writeFakePhoto(env.srcDir, 'food.jpg'), captureSource: 'camera' as const, width: 320, height: 240 };
  const { mealId } = await submitPhoto(env.deps, { ...input, recognizeWithConsent: key ? true : undefined });
  if (key) await runPendingJobs(env.deps);
  const before = (await findMealRecord(env.deps.db, mealId))!;
  env.clock.t++;
  return { env, mealId, before, input };
}
async function approve(env: Awaited<ReturnType<typeof makeEnv>>, jobId: string) {
  await authorizeJobs(env.deps.db, [jobId], (await env.deps.keys.verifiedInstance())!, env.clock.t, 'manual');
}
async function snapshot(env: Awaited<ReturnType<typeof makeEnv>>, mealId: string) {
  return {
    meal: await env.deps.db.getFirstAsync('SELECT revision,captured_at_utc,statistics_date,meal_type FROM meals WHERE id=?', [mealId]),
    foods: await env.deps.db.getAllAsync("SELECT * FROM food_items WHERE meal_id=? AND status='active' ORDER BY id", [mealId]),
  };
}

test('append preserves identity/date/slot; independently authorized single new photo becomes pending then selected foods merge once', async () => {
  const { env, mealId, before, input } = await setup();
  try {
    const db = env.deps.db;
    await db.runAsync("UPDATE meals SET meal_type='晚餐' WHERE id=?", [mealId]);
    const base = await snapshot(env, mealId);
    const added = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'append' });
    assert.equal((await db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM meals'))?.n, 1);
    assert.deepEqual(await snapshot(env, mealId), base);
    assert.equal((await listMealPhotos(db, mealId)).length, 2);
    assert.equal(await db.getFirstAsync('SELECT * FROM job_cost_consents WHERE job_id=?', [added.jobId]), null);
    await runPendingJobs(env.deps); // cancel authorization / original authorization cannot authorize append
    assert.equal(env.calls.length, 1);
    const photo = await db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE id=(SELECT photo_id FROM ai_jobs WHERE id=?)', [added.jobId]);
    const prepared: string[] = [];
    env.deps.prepareImage = async uri => { prepared.push(uri); return { base64: 'TkVX', sha256: '0'.repeat(64), width: 10, height: 10 }; };
    const result = JSON.parse(VALID_RECOGNITION);
    result.food_items = [ { ...result.food_items[0], display_name: '鸡蛋', kcal: 80, protein_g: 6, fat_g: 5, carbs_g: 1,
      portion: { ...(result.food_items[0].portion as Record<string, unknown>), group: 'egg' } },
      { ...result.food_items[0], display_name: '重复的米饭',
        portion: { ...(result.food_items[0].portion as Record<string, unknown>), group: 'rice-2' } } ];
    env.setResponder(async () => okCompletion(JSON.stringify(result)));
    await approve(env, added.jobId);
    await runPendingJobs(env.deps);
    assert.deepEqual(prepared, [env.deps.files.toUri(photo!.relative_path)]);
    const sent = JSON.stringify(env.calls[1]!.body);
    const body = env.calls[1]!.body as { messages: { content: { type: string }[] }[] };
    assert.equal(body.messages[1]!.content.filter(c => c.type === 'image_url').length, 1);
    assert.match(sent, /TkVX/);
    assert.deepEqual(await snapshot(env, mealId), base);
    const pending = (await pendingAppend(db, mealId))!;
    assert.equal(pending.foods.length, 2);
    assert.equal(JSON.parse((await findMealRecord(db, mealId))!.result_json!).food_items[0].display_name, '米饭');
    await assert.rejects(appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'blocked' }), /先确认或放弃/);
    await assert.rejects(queueMealCorrection(db, { mealId, jobId: 'correct', description: '鸡蛋', promptVersion: PROMPT_VERSION,
      now: env.clock.t, keyInstanceId: (await env.deps.keys.verifiedInstance())! }), /先确认或放弃/);
    await resolveAppend(db, mealId, added.jobId, [0, 0], ++env.clock.t);
    assert.equal((await findMealRecord(db, mealId))!.revision, before.revision + 1);
    const dash = await loadDashboard(db, env.clock.t, 480);
    assert.deepEqual(dash.meals[0]!.names, ['米饭', '鸡蛋']);
    assert.deepEqual(dash.total && { kcal: dash.total.kcal, protein: dash.total.protein, fat: dash.total.fat, carbs: dash.total.carbs },
      { kcal: 275, protein: 10, fat: 5.4, carbs: 43 });
    assert.equal(dash.meals[0]!.photoPath, before.relative_path);
    assert.equal(JSON.parse((await findMealRecord(db, mealId))!.snapshot_foods_json!).length, 2);
    await assert.rejects(resolveAppend(db, mealId, added.jobId, [0], env.clock.t), /已变化/);
    const replay = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'append' });
    assert.equal(replay.created, false);
  } finally { env.cleanup(); }
});

test('discard all changes no revision/foods and permits another append; concurrent/replayed submit is idempotent', async () => {
  const { env, mealId, input } = await setup();
  try {
    const base = await snapshot(env, mealId);
    const [a, b] = await Promise.all([1, 2].map(() => appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'same' })));
    assert.ok(a); assert.ok(b);
    assert.equal(a.jobId, b.jobId); assert.equal(a.created, true); assert.equal(b.created, false);
    assert.equal((await listMealPhotos(env.deps.db, mealId)).length, 2);
    await approve(env, a.jobId); await runPendingJobs(env.deps);
    await resolveAppend(env.deps.db, mealId, a.jobId, [], ++env.clock.t);
    assert.deepEqual(await snapshot(env, mealId), base);
    assert.equal(await pendingAppend(env.deps.db, mealId), null);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 195);
    assert.equal((await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'next' })).created, true);
  } finally { env.cleanup(); }
});

for (const state of ['queued', 'processing', 'retry_wait']) test(`${state} blocks append and correction transactionally and cleans new file`, async () => {
  const { env, mealId, input, before } = await setup();
  try {
    await env.deps.db.runAsync('UPDATE ai_jobs SET state=? WHERE id=?', [state, before.job_id]);
    const files = await env.deps.files.listPhotos();
    await assert.rejects(appendMealPhoto(env.deps, { ...input, mealId, clientOpId: state }), /正在识别/);
    assert.deepEqual(await env.deps.files.listPhotos(), files);
    await assert.rejects(queueMealCorrection(env.deps.db, { mealId, jobId: 'blocked', description: '米饭', promptVersion: PROMPT_VERSION,
      now: env.clock.t, keyInstanceId: (await env.deps.keys.verifiedInstance())! }), /正在识别/);
  } finally { env.cleanup(); }
});

test('five nondeleted photos limit and deleted-meal race reject and clean persisted files; delete removes all photos', async () => {
  const { env, mealId, input } = await setup();
  try {
    for (let i = 0; i < 4; i++) {
      const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: `add-${i}` });
      await approve(env, add.jobId); await runPendingJobs(env.deps);
      await resolveAppend(env.deps.db, mealId, add.jobId, [], ++env.clock.t);
    }
    await env.deps.db.runAsync("UPDATE meal_photos SET status='missing' WHERE id=(SELECT id FROM meal_photos WHERE meal_id=? LIMIT 1)", [mealId]);
    const files = await env.deps.files.listPhotos();
    await assert.rejects(appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'sixth' }), /每餐最多 5 张照片/);
    assert.deepEqual(await env.deps.files.listPhotos(), files);
    const paths = (await listMealPhotos(env.deps.db, mealId)).map(p => p.relative_path);
    await deleteMeal(env.deps, mealId);
    for (const path of paths) assert.equal(await env.deps.files.exists(path), false);
    assert.equal((await listMealPhotos(env.deps.db, mealId)).length, 0);
    await assert.rejects(appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'deleted' }), /记录已删除/);
    assert.equal((await env.deps.files.listPhotos()).filter(p => p.endsWith('.jpg')).length, 0);
  } finally { env.cleanup(); }
});

for (const bad of ['unreliable', 'empty', 'http', 'parse']) test(`append ${bad} retains old nutrition/revision and photo, can retry via existing authorization`, async () => {
  const { env, mealId, input } = await setup();
  try {
    const base = await snapshot(env, mealId);
    const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: bad });
    await approve(env, add.jobId);
    const result = JSON.parse(VALID_RECOGNITION);
    if (bad === 'unreliable') result.unreliable_image = true;
    if (bad === 'empty') result.food_items = [];
    env.setResponder(async () => bad === 'http' ? { status: 400, body: '{}' } : okCompletion(bad === 'parse' ? '{bad' : JSON.stringify(result)));
    assert.equal((await runPendingJobs(env.deps)).failed, 1);
    assert.deepEqual(await snapshot(env, mealId), base);
    assert.equal((await listMealPhotos(env.deps.db, mealId)).length, 2);
    assert.equal(await pendingAppend(env.deps.db, mealId), null);
    assert.equal((await findMealRecord(env.deps.db, mealId))!.job_state, 'failed_final');
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 195);
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    await approve(env, add.jobId); await runPendingJobs(env.deps);
    assert.ok(await pendingAppend(env.deps.db, mealId));
  } finally { env.cleanup(); }
});

test('no key / paused key save only, no inherited consent, no transport request', async () => {
  const { env, mealId, input } = await setup();
  try {
    await env.deps.keys.remove();
    const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'no-key' });
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'no_key');
    assert.equal(env.calls.length, 1);
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    await setKeyPauseReason(env.deps.db, 'auth');
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
    await setKeyPauseReason(env.deps.db, null);
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 1);
    assert.equal(await env.deps.db.getFirstAsync('SELECT * FROM job_cost_consents WHERE job_id=?', [add.jobId]), null);
  } finally { env.cleanup(); }
});

for (const hasOld of [true, false]) for (const description of [null, '用户说明']) for (const bad of ['unreliable', 'empty']) {
  test(`completeJob regression old=${hasOld} description=${description} ${bad} never increments revision`, async () => {
    const { env, mealId, before } = await setup();
    try {
      if (!hasOld) await env.deps.db.runAsync('DELETE FROM food_items WHERE meal_id=?', [mealId]);
      await env.deps.db.runAsync('UPDATE meals SET user_description=? WHERE id=?', [description, mealId]);
      const base = await snapshot(env, mealId);
      await env.deps.db.runAsync("UPDATE ai_jobs SET state='processing' WHERE id=?", [before.job_id]);
      const result = JSON.parse(VALID_RECOGNITION);
      if (bad === 'unreliable') result.unreliable_image = true; else result.food_items = [];
      await completeJob(env.deps.db, { jobId: before.job_id, now: ++env.clock.t, httpStatus: 200, model: 'mock', finishReason: 'stop',
        promptTokens: null, completionTokens: null, totalTokens: null, latencyMs: 1, resultJson: JSON.stringify(result) });
      assert.deepEqual(await snapshot(env, mealId), base);
      assert.equal((await findMealRecord(env.deps.db, mealId))!.meal_status, 'completed');
    } finally { env.cleanup(); }
  });
}

test('deletion while append file is being persisted rejects DB association and cleans the newly saved file', async () => {
  const { env, mealId, input } = await setup();
  try {
    const compress = env.deps.files.compressPhoto;
    env.deps.files.compressPhoto = async (from, main, thumb) => { await compress(from, main, thumb); await deleteMeal(env.deps, mealId); };
    await assert.rejects(appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'race-delete' }), /记录已删除/);
    assert.deepEqual(await env.deps.files.listPhotos(), []);
    assert.equal((await listMealPhotos(env.deps.db, mealId)).length, 0);
  } finally { env.cleanup(); }
});

test('review survives persistence reload, refuses stale revisions and accepts discard without changing the latest foods', async () => {
  const { env, mealId, input } = await setup();
  try {
    const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'stale' });
    await approve(env, add.jobId); await runPendingJobs(env.deps);
    // Simulate a conflicting external write to the meal's version. Guard remains in the transaction.
    await env.deps.db.runAsync('UPDATE meals SET revision=revision+1 WHERE id=?', [mealId]);
    const base = await snapshot(env, mealId);
    await assert.rejects(resolveAppend(env.deps.db, mealId, add.jobId, [0], env.clock.t), /餐食已变化/);
    assert.deepEqual(await snapshot(env, mealId), base);
    await resolveAppend(env.deps.db, mealId, add.jobId, [], env.clock.t);
    assert.deepEqual(await snapshot(env, mealId), base);
  } finally { env.cleanup(); }
});

test('many accepted candidates across photos keep canonical detail foods and nutrition beyond the single-request item limit', async () => {
  const { env, mealId, input } = await setup();
  try {
    const result = JSON.parse(VALID_RECOGNITION);
    result.food_items = Array.from({ length: 20 }, (_, i) => ({ ...result.food_items[0], display_name: `食物${i}`,
      portion: { ...(result.food_items[0].portion as Record<string, unknown>), group: `g${i}` } }));
    env.setResponder(async () => okCompletion(JSON.stringify(result)));
    for (let i = 0; i < 2; i++) {
      const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: `twenty-${i}` });
      await approve(env, add.jobId); await runPendingJobs(env.deps);
      await resolveAppend(env.deps.db, mealId, add.jobId, Array.from({ length: 20 }, (_, j) => j), ++env.clock.t);
    }
    const record = (await findMealRecord(env.deps.db, mealId))!;
    assert.equal(JSON.parse(record.snapshot_foods_json!).length, 41);
    const dashboard = await loadDashboard(env.deps.db, env.clock.t, 480);
    assert.equal(dashboard.total?.kcal, 195 * 41);
    assert.equal(dashboard.meals[0]!.names.length, 41);
    assert.equal(dashboard.meals[0]!.recognition?.quality, 'reliable');
  } finally { env.cleanup(); }
});

test('legacy malformed recognition JSON does not break current snapshot reads', async () => {
  const { env, mealId, before } = await setup();
  try {
    await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=? WHERE id=?', ['{invalid', before.job_id]);
    assert.equal((await findMealRecord(env.deps.db, mealId))!.revision, before.revision);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 195);
  } finally { env.cleanup(); }
});

test('confirm failure rolls back copied foods, deleted old rows, review state and revision together', async () => {
  const { env, mealId, input } = await setup();
  try {
    const add = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'rollback' });
    await approve(env, add.jobId); await runPendingJobs(env.deps);
    const base = await snapshot(env, mealId);
    const transaction = env.deps.db.transaction;
    env.deps.db.transaction = task => transaction(tx => task({ ...tx, runAsync: async (sql, params) => {
      if (sql.includes('INSERT INTO food_items') && !sql.includes('SELECT')) throw new Error('simulated disk full');
      return tx.runAsync(sql, params);
    } }));
    await assert.rejects(resolveAppend(env.deps.db, mealId, add.jobId, [0], env.clock.t), /simulated disk full/);
    env.deps.db.transaction = transaction;
    assert.deepEqual(await snapshot(env, mealId), base);
    assert.equal((await pendingAppend(env.deps.db, mealId))!.jobId, add.jobId);
    await resolveAppend(env.deps.db, mealId, add.jobId, [0], env.clock.t);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 390);
  } finally { env.cleanup(); }
});

test('UX-2 追加任务按 ID 读取新增照片，自动合并保留原比例和相同餐食', async () => {
  const { env, mealId, before, input } = await setup();
  try {
    const db = env.deps.db;
    const oldPhotos = await listMealPhotos(db, mealId);
    await db.runAsync("UPDATE food_items SET intake_ratio=0.5 WHERE meal_id=? AND status='active'", [mealId]);
    env.clock.t -= 2; // A wall-clock rollback cannot move a newly appended photo ahead of the original.
    const result = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'ux2' });
    const duplicate = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'ux2' });
    assert.equal(duplicate.jobId, result.jobId);
    assert.equal(duplicate.created, false);
    const job = (await findMealRecord(db, mealId, result.jobId))!;
    assert.equal((await findMealRecord(db, mealId))?.job_id, result.jobId);
    const photos = await listMealPhotos(db, mealId);
    assert.equal(job.photo_id, before.photo_id);
    assert.deepEqual(photos.slice(0, 1), oldPhotos);
    assert.equal(job.job_photo_id, photos[1]?.id);
    assert.equal((await findMealRecord(db, mealId, before.job_id))?.job_id, before.job_id);
    assert.equal(await findMealRecord(db, "different-meal", before.job_id), null);
    const response = JSON.parse(VALID_RECOGNITION);
    response.food_items[0].display_name = '鸡蛋';
    env.setResponder(async () => okCompletion(JSON.stringify(response)));
    await approve(env, result.jobId);
    await runPendingJobs(env.deps, { acceptAppendFoods: true });
    assert.equal((await findMealRecord(db, mealId, result.jobId))!.append_review_status, 'accepted');
    const totals = await loadDashboard(db, env.clock.t, 480);
    assert.equal(totals.meals.length, 1);
    assert.equal(totals.total?.kcal, 195 * 1.5);
    const foods = await db.getAllAsync<{ display_name: string; intake_ratio: number }>('SELECT display_name,intake_ratio FROM food_items WHERE meal_id=? AND status=\'active\' ORDER BY intake_ratio', [mealId]);
    assert.deepEqual(foods.map(f => [f.display_name, f.intake_ratio]), [['米饭', 0.5], ['鸡蛋', 1]]);
  } finally { env.cleanup(); }
});

test('unconfirmed appended photo stays queued across queue runs and restart without sending', async () => {
  const { env, mealId, input } = await setup();
  try {
    const added = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'consent-required' });
    const calls = env.calls.length;
    await runPendingJobs(env.deps);
    await runPendingJobs(env.deps);
    const job = await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE id=?', [added.jobId]);
    const consent = await env.deps.db.getFirstAsync('SELECT * FROM job_cost_consents WHERE job_id=?', [added.jobId]);
    assert.equal(job?.state, 'queued');
    assert.equal(consent, null);
    assert.equal(env.calls.length, calls);
  } finally { env.cleanup(); }
});

test('delivery_uncertain appended job is not automatically resent', async () => {
  const { env, mealId, input } = await setup();
  try {
    const added = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'uncertain' });
    await approve(env, added.jobId);
    await markDeliveryUncertain(env.deps.db, added.jobId, ++env.clock.t);
    const calls = env.calls.length;
    await runPendingJobs(env.deps);
    const consent = await env.deps.db.getFirstAsync<{ state: string }>('SELECT state FROM job_cost_consents WHERE job_id=?', [added.jobId]);
    assert.equal(consent?.state, 'delivery_uncertain');
    assert.equal(env.calls.length, calls);
  } finally { env.cleanup(); }
});

test('accepted append keeps the original excluded evidence and does not recount it', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const fish = { display_name: '香辣烤鱼', visual_evidence: '整鱼覆辣椒', preparation: '烤', exclusion_reason: '个人摄入不明',
      portion: { group: 'fish', region: '主盘', scope: 'shared', kind: 'mixed', size: 'large', basis: '' } };
    env.setResponder(async () => okCompletion(JSON.stringify({ food_items: [], shared_plate_or_portion_ambiguous: true,
      unreliable_image: false, uncertainty_notes: [], excluded_items: [fish] })));
    const input = { sourceUri: await writeFakePhoto(env.srcDir, 'fish.jpg'), captureSource: 'camera' as const, width: 320, height: 240 };
    const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'fish-base', recognizeWithConsent: true });
    await runPendingJobs(env.deps);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total, null);

    const added = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'fish-append' });
    const egg = JSON.parse(VALID_RECOGNITION);
    egg.food_items[0].display_name = '鸡蛋';
    env.setResponder(async () => okCompletion(JSON.stringify(egg)));
    await approve(env, added.jobId);
    await runPendingJobs(env.deps, { acceptAppendFoods: true });

    const result = JSON.parse((await findMealRecord(env.deps.db, mealId))!.result_json!);
    assert.deepEqual(result.carried_excluded_items.map((food: { display_name: string }) => food.display_name), ['香辣烤鱼']);
    assert.deepEqual((await loadDashboard(env.deps.db, env.clock.t, 480)).meals[0]!.names, ['鸡蛋']);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 195);

    const second = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'fish-append-2' });
    const greens = JSON.parse(VALID_RECOGNITION);
    greens.food_items[0].display_name = '炒青菜';
    env.setResponder(async () => okCompletion(JSON.stringify(greens)));
    await approve(env, second.jobId);
    await runPendingJobs(env.deps, { acceptAppendFoods: true });
    const after = JSON.parse((await findMealRecord(env.deps.db, mealId))!.result_json!);
    assert.deepEqual(after.carried_excluded_items.map((food: { display_name: string }) => food.display_name), ['香辣烤鱼']);
  } finally { env.cleanup(); }
});

test('historical accepted append without carried field still exposes old excluded evidence', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const fish = { display_name: '香辣烤鱼', visual_evidence: '整鱼覆辣椒', preparation: '烤', exclusion_reason: '个人摄入不明',
      portion: { group: 'fish', region: '主盘', scope: 'shared', kind: 'mixed', size: 'large', basis: '' } };
    env.setResponder(async () => okCompletion(JSON.stringify({ food_items: [], shared_plate_or_portion_ambiguous: true,
      unreliable_image: false, uncertainty_notes: [], excluded_items: [fish] })));
    const input = { sourceUri: await writeFakePhoto(env.srcDir, 'history-fish.jpg'), captureSource: 'camera' as const, width: 320, height: 240 };
    const { mealId } = await submitPhoto(env.deps, { ...input, clientOpId: 'history-fish-base', recognizeWithConsent: true });
    await runPendingJobs(env.deps);
    const added = await appendMealPhoto(env.deps, { ...input, mealId, clientOpId: 'history-fish-append' });
    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    await approve(env, added.jobId);
    await runPendingJobs(env.deps, { acceptAppendFoods: true });

    // Simulate a pre-fix accepted append: remove only the newly introduced carried field.
    const active = await env.deps.db.getFirstAsync<{ id: string; result_json: string }>(
      "SELECT id,result_json FROM ai_jobs WHERE meal_id=? AND idempotency_key LIKE 'append_photo:v1:%' ORDER BY updated_at DESC LIMIT 1", [mealId]);
    const old = JSON.parse(active!.result_json);
    delete old.carried_excluded_items;
    await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=? WHERE id=?', [JSON.stringify(old), active!.id]);

    const view = await createMealDetailReader({ db: env.deps.db, now: env.deps.now, tzOffsetMin: env.deps.tzOffsetMin,
      verifiedKeyInstance: () => env.deps.keys.verifiedInstance() }).read(mealId);
    assert.deepEqual(view.historicalExcluded.map((food: { display_name: string }) => food.display_name), ['香辣烤鱼']);
  } finally { env.cleanup(); }
});
