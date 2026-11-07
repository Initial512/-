import test from 'node:test';
import assert from 'node:assert/strict';

import { deleteMeal, deferredStartupMaintenance } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { setPhotoTaskDescription } from '../src/infrastructure/persistence/mealRepository.ts';
import { clearDeletedMealTaskText } from '../src/infrastructure/persistence/retention.ts';
import { getLogEntries } from '../src/infrastructure/logging/logger.ts';
import { makeEnv, TEST_KEY, VALID_RECOGNITION, writeFakePhoto } from './helpers/nodeAdapters.ts';

test('删餐清理所有任务直接文本并保留状态、确认数据、授权与尝试', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const create = async (name: string) => (await submitPhoto(env.deps, {
      clientOpId: name, sourceUri: await writeFakePhoto(env.srcDir, name),
      captureSource: 'camera', width: 1, height: 1, recognizeWithConsent: true,
    })).mealId;
    const mealId = await create('privacy-target.jpg');
    const otherId = await create('privacy-other.jpg');
    const job = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [mealId]))!;
    const otherJob = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [otherId]))!;
    const recognition = JSON.parse(VALID_RECOGNITION);
    const inputs = [
      { state: 'completed', json: JSON.stringify({ ...recognition, task_description: 'private', append_review: { status: 'pending' }, replace_review: { status: 'accepted' }, extension: { value: 42 } }) },
      { state: 'processing', json: '{"task_description":"one","task_description":"two","keep":true}' },
      { state: 'queued', json: null },
      { state: 'retry_wait', json: '{"keep":"unchanged"}' },
      { state: 'failed_final', json: '{broken private' },
      { state: 'cancelled', json: '["private"]' },
      { state: 'completed', json: '"private scalar"' },
      { state: 'completed', json: 'null' },
    ];
    // Extra state combinations are structural fixtures, not claims of production reachability.
    for (const [index, input] of inputs.entries()) {
      const id = index === 0 ? job.id : `privacy-fixture-${index}`;
      if (index > 0) await env.deps.db.runAsync(`INSERT INTO ai_jobs
        (id,idempotency_key,kind,meal_id,photo_id,state,attempts,next_attempt_at,prompt_version,created_at,updated_at)
        SELECT ?,? ,kind,meal_id,photo_id,'queued',0,next_attempt_at,prompt_version,created_at,updated_at FROM ai_jobs WHERE id=?`,
      [id, `privacy-fixture-key-${index}`, job.id]);
      await env.deps.db.runAsync('UPDATE ai_jobs SET state=?,result_json=?,raw_content_excerpt=? WHERE id=?', [input.state, input.json, 'private excerpt', id]);
    }
    await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE id=?', ['{"task_description":"other"}', 'other excerpt', otherJob.id]);
    await env.deps.db.runAsync("INSERT INTO job_request_attempts(job_id,started_at,outcome) VALUES (?,?,'reserved')", [job.id, env.clock.t]);
    const consent = await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents ORDER BY job_id');
    const attempts = await env.deps.db.getAllAsync('SELECT * FROM job_request_attempts ORDER BY id');
    await deleteMeal(env.deps, mealId);
    for (const [index, input] of inputs.entries()) {
      const id = index === 0 ? job.id : `privacy-fixture-${index}`;
      const row = (await env.deps.db.getFirstAsync<{ state: string; result_json: string | null; raw_content_excerpt: string | null }>(
        'SELECT state,result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [id]))!;
      assert.equal(row.state, input.state === 'completed' ? 'completed' : 'cancelled');
      assert.equal(row.raw_content_excerpt, null);
      if (index === 0) {
        const result = JSON.parse(row.result_json!);
        assert.equal(Object.hasOwn(result, 'task_description'), false);
        assert.deepEqual(result.food_items, recognition.food_items);
        assert.deepEqual(result.append_review, { status: 'pending' });
        assert.deepEqual(result.replace_review, { status: 'accepted' });
        assert.deepEqual(result.extension, { value: 42 });
      } else if (index === 1) assert.deepEqual(JSON.parse(row.result_json!), { keep: true });
      else if (index === 3) assert.equal(row.result_json, input.json);
      else assert.equal(row.result_json, null);
    }
    assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM job_cost_consents ORDER BY job_id'), consent);
    assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM job_request_attempts ORDER BY id'), attempts);
    const other = await env.deps.db.getFirstAsync<{ result_json: string; raw_content_excerpt: string }>('SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE id=?', [otherJob.id]);
    assert.equal(other?.result_json, '{"task_description":"other"}');
    assert.equal(other?.raw_content_excerpt, 'other excerpt');
  } finally { env.cleanup(); }
});

test('历史任务清理独立于节流、幂等且保持正常餐食和墓碑', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    const ids: string[] = [];
    for (const name of ['history-task.jpg', 'history-empty.jpg', 'history-live.jpg']) {
      ids.push((await submitPhoto(env.deps, { clientOpId: name, sourceUri: await writeFakePhoto(env.srcDir, name),
        captureSource: 'camera', width: 1, height: 1, recognizeWithConsent: true })).mealId);
    }
    await env.deps.db.runAsync('UPDATE meals SET deleted_at=? WHERE id IN (?,?)', [env.clock.t, ids[0]!, ids[1]!]);
    await env.deps.db.runAsync('DELETE FROM ai_jobs WHERE meal_id=?', [ids[1]!]);
    await env.deps.db.runAsync('DELETE FROM meal_photos WHERE meal_id=?', [ids[1]!]);
    await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE meal_id IN (?,?)',
      ['{"task_description":"secret","keep":1}', 'excerpt', ids[0]!, ids[2]!]);
    await env.deps.db.runAsync("INSERT INTO app_settings(key,value) VALUES('meal_retention_last_run_v1',?)", [String(env.clock.t)]);
    await deferredStartupMaintenance(env.deps);
    const row = (await env.deps.db.getFirstAsync<{ result_json: string; raw_content_excerpt: string | null; state: string }>('SELECT result_json,raw_content_excerpt,state FROM ai_jobs WHERE meal_id=?', [ids[0]!]))!;
    assert.deepEqual(JSON.parse(row.result_json), { keep: 1 });
    assert.equal(row.raw_content_excerpt, null);
    assert.equal(row.state, 'queued');
    const before = await env.deps.db.getAllAsync('SELECT * FROM ai_jobs ORDER BY id');
    await clearDeletedMealTaskText(env.deps.db);
    assert.deepEqual(await env.deps.db.getAllAsync('SELECT * FROM ai_jobs ORDER BY id'), before);
    assert.equal((await env.deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE meal_id=?', [ids[2]!]))?.result_json, '{"task_description":"secret","keep":1}');
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM meals WHERE id IN (?,?) AND deleted_at IS NOT NULL', [ids[0]!, ids[1]!]))?.n, 2);
  } finally { env.cleanup(); }
});

test('说明写入和删餐的两种事务顺序均不会在墓碑恢复文本', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    const meal = await submitPhoto(env.deps, { clientOpId: 'privacy-order', sourceUri: await writeFakePhoto(env.srcDir, 'order.jpg'),
      captureSource: 'camera', width: 1, height: 1, recognizeWithConsent: true });
    const job = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [meal.mealId]))!;
    await env.deps.db.runAsync('UPDATE ai_jobs SET idempotency_key=? WHERE id=?', ['append_photo:v1:privacy-order', job.id]);
    await setPhotoTaskDescription(env.deps.db, job.id, 'before delete', env.clock.t);
    await deleteMeal(env.deps, meal.mealId);
    await assert.rejects(setPhotoTaskDescription(env.deps.db, job.id, 'after delete', env.clock.t), /任务已变化/);
    const row = (await env.deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE id=?', [job.id]))!;
    assert.equal(Object.hasOwn(JSON.parse(row.result_json), 'task_description'), false);
  } finally { env.cleanup(); }
});

test('历史清理异常不泄露错误内容，后续维护可以重试', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    const meal = await submitPhoto(env.deps, { clientOpId: 'privacy-retry', sourceUri: await writeFakePhoto(env.srcDir, 'retry.jpg'),
      captureSource: 'camera', width: 1, height: 1, recognizeWithConsent: true });
    await env.deps.db.runAsync('UPDATE meals SET deleted_at=? WHERE id=?', [env.clock.t, meal.mealId]);
    await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=? WHERE meal_id=?', ['{"task_description":"secret"}', meal.mealId]);
    await env.deps.db.execAsync(`CREATE TEMP TRIGGER privacy_cleanup_failure BEFORE UPDATE OF result_json ON ai_jobs
      BEGIN SELECT RAISE(ABORT, 'sensitive injected error'); END;`);
    await deferredStartupMaintenance(env.deps);
    const entry = getLogEntries().filter(e => e.event === 'startup.deleted_task_text_failed').at(-1);
    assert.ok(entry);
    assert.equal(entry.detail, '{}');
    assert.equal((await env.deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE meal_id=?', [meal.mealId]))?.result_json, '{"task_description":"secret"}');
    await env.deps.db.execAsync('DROP TRIGGER privacy_cleanup_failure');
    await deferredStartupMaintenance(env.deps);
    assert.deepEqual(JSON.parse((await env.deps.db.getFirstAsync<{ result_json: string }>('SELECT result_json FROM ai_jobs WHERE meal_id=?', [meal.mealId]))!.result_json), {});
  } finally { env.cleanup(); }
});

test('并发发起说明写入和删餐，串行事务两种顺序均清理文本', async () => {
  const env = await makeEnv();
  try {
    await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t);
    for (const writeFirst of [true, false]) {
      const name = writeFirst ? 'write-first.jpg' : 'delete-first.jpg';
      const meal = await submitPhoto(env.deps, { clientOpId: name, sourceUri: await writeFakePhoto(env.srcDir, name),
        captureSource: 'camera', width: 1, height: 1, recognizeWithConsent: true });
      const job = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [meal.mealId]))!;
      await env.deps.db.runAsync('UPDATE ai_jobs SET idempotency_key=? WHERE id=?', [`append_photo:v1:${name}`, job.id]);
      const write = () => setPhotoTaskDescription(env.deps.db, job.id, 'concurrent secret', env.clock.t);
      const remove = () => deleteMeal(env.deps, meal.mealId);
      const results = await Promise.allSettled(writeFirst ? [write(), remove()] : [remove(), write()]);
      assert.equal(results[writeFirst ? 0 : 1]?.status, writeFirst ? 'fulfilled' : 'rejected');
      assert.equal(results[writeFirst ? 1 : 0]?.status, 'fulfilled');
      const row = await env.deps.db.getFirstAsync<{ result_json: string | null }>('SELECT result_json FROM ai_jobs WHERE id=?', [job.id]);
      assert.equal(row?.result_json === null || !Object.hasOwn(JSON.parse(row!.result_json!), 'task_description'), true);
    }
  } finally { env.cleanup(); }
});
