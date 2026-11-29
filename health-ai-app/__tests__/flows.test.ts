/**
 * 端到端用例（Node 环境）：真实 SQLite + 真实文件系统 + 替身 fetch。
 * 这些测试证明本地逻辑正确，不能替代真机与真实 DeepSeek 调用验证。
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { recognizeLatestPhoto as runPendingJobs } from './helpers/explicitRecognition.ts';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto, type SubmitPhotoInput } from '../src/application/submitPhoto.ts';
import { thumbRelativePath } from '../src/domain/photos/photoPaths.ts';
import { countFailedRecognition, listActiveMeals, queueMealCorrection } from '../src/infrastructure/persistence/mealRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { VALID_RECOGNITION, makeEnv, okCompletion, openNodeDb, writeFakePhoto, type TestEnv } from './helpers/nodeAdapters.ts';

let env: TestEnv;

beforeEach(async () => {
  env = await makeEnv();
});
afterEach(() => env.cleanup());

async function pickInput(name = 'IMG_0001.jpg', clientOpId = 'op-0001'): Promise<SubmitPhotoInput> {
  return {
    clientOpId,
    sourceUri: await writeFakePhoto(env.srcDir, name),
    captureSource: 'library',
    width: 4032,
    height: 3024,
    capturedAtUtc: null,
  };
}

async function jobRow() {
  const rows = await listActiveMeals(env.deps.db);
  assert.equal(rows.length, 1);
  return rows[0]!;
}

describe('照片保存与幂等', () => {
  test('照片复制到私有目录并记录 sha256；数据库引用相对路径', async () => {
    const r = await submitPhoto(env.deps, await pickInput());
    assert.ok(r.created);
    const row = await jobRow();
    assert.match(row.relative_path, /^photos\/[A-Za-z0-9-]+\.jpg$/);
    assert.ok(await env.deps.files.exists(row.relative_path));
    assert.equal(row.job_state, 'queued');
    assert.equal(row.statistics_date, '2026-10-26'); // 12:30 北京时间
    const stored = await env.deps.db.getFirstAsync<{ sha256: string }>('SELECT sha256 FROM meal_photos');
    assert.equal(stored?.sha256, await env.deps.files.sha256(row.relative_path), 'sha256 记录的是落盘主图，而不是原图');
    const tmp = await env.deps.files.listPhotos();
    // 原图只作临时文件：落盘后只剩主图和缩略图。
    assert.deepEqual(tmp.sort(), [row.relative_path, thumbRelativePath(row.relative_path)].sort(), 'tmp 文件不应残留');
  });

  test('并发连点两次：只生成一条餐食，只保留一个照片文件', async () => {
    const input = await pickInput();
    const [a, b] = await Promise.all([submitPhoto(env.deps, input), submitPhoto(env.deps, input)]);
    assert.equal(a.mealId, b.mealId);
    assert.equal([a, b].filter((x) => x.created).length, 1);
    const n = await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM meals');
    assert.equal(n?.n, 1);
    assert.equal((await env.deps.files.listPhotos()).filter((p) => !p.endsWith('.thumb.jpg')).length, 1);
  });

  test('顺序重复提交（含进程重启后重放）同样只生成一条', async () => {
    const input = await pickInput();
    await submitPhoto(env.deps, input);
    const again = await submitPhoto(env.deps, input);
    assert.equal(again.created, false);

    env.nodeDb.close();
    const reopened = await openNodeDb(env.dbPath);
    const deps2 = { ...env.deps, db: reopened.db };
    const third = await submitPhoto(deps2, input);
    assert.equal(third.created, false);
    const n = await reopened.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM meals');
    assert.equal(n?.n, 1);
    reopened.close();
  });

  test('不同的拍照操作生成不同餐食', async () => {
    await submitPhoto(env.deps, await pickInput('a.jpg', 'op-a'));
    await submitPhoto(env.deps, await pickInput('b.jpg', 'op-b'));
    const n = await env.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM meals');
    assert.equal(n?.n, 2);
  });
});

describe('识别任务调度', () => {
  test('有 Key + 在线：调用一次并保存结构化结果与 token 用量', async () => {
    env.enableAi();
    await submitPhoto(env.deps, { ...await pickInput() });
    const s = await runPendingJobs(env.deps);
    assert.equal(s.completed, 1);
    assert.equal(env.calls.length, 1);
    const row = await jobRow();
    assert.equal(row.job_state, 'completed');
    assert.equal(row.meal_status, 'completed');
    assert.equal(row.total_tokens, 952);
    assert.equal(row.last_http_status, 200);
    assert.equal(row.model, 'deepseek-flash');
    assert.equal(JSON.parse(row.result_json!).food_items[0].display_name, '米饭');
  });

  test('无 Key：不发请求，任务保持 queued', async () => {
    await submitPhoto(env.deps, await pickInput());
    const s = await runPendingJobs(env.deps);
    assert.equal(s.stopReason, 'done');
    assert.equal(env.calls.length, 0);
    assert.equal((await jobRow()).job_state, 'queued');
  });

  test('离线：保留队列；恢复网络后补做成功', async () => {
    env.enableAi();
    await submitPhoto(env.deps, { ...await pickInput() });
    env.online.v = false;
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'offline');
    assert.equal(env.calls.length, 0);
    assert.equal((await jobRow()).job_state, 'queued');
    env.online.v = true;
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
  });

  test('照片文件丢失：不调用 API，标记 photo_missing / failed_final', async () => {
    env.enableAi();
    await submitPhoto(env.deps, { ...await pickInput() });
    await env.deps.files.remove((await jobRow()).relative_path);
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0);
    const row = await jobRow();
    assert.equal(row.job_state, 'failed_final');
    assert.equal(row.last_error_class, 'photo_missing');
    assert.equal(row.photo_status, 'missing');
  });

  test('模型输出不合规：failed_final + 保存脱敏原文片段，不写结果', async () => {
    env.enableAi();
    await submitPhoto(env.deps, { ...await pickInput() });
    env.setResponder(async () => okCompletion('这张图片里有米饭，大约 300 大卡'));
    await runPendingJobs(env.deps);
    const row = await jobRow();
    assert.equal(row.job_state, 'failed_final');
    assert.equal(row.last_error_class, 'response_parse');
    assert.equal(row.result_json, null);
    assert.match(row.raw_content_excerpt ?? '', /米饭/);
    assert.equal(row.total_tokens, 952, '失败也记录已产生的 token 用量');
  });

  test('请求进行中删除餐食：晚到结果被丢弃，记录不会复活', async () => {
    env.enableAi();
    const { mealId } = await submitPhoto(env.deps, { ...await pickInput() });
    await env.deps.db.runAsync('UPDATE meals SET user_description=? WHERE id=?', ['late private note', mealId]);
    let release: () => void = () => undefined;
    env.setResponder(
      () =>
        new Promise((resolve) => {
          release = () => resolve(okCompletion(VALID_RECOGNITION));
        }),
    );
    const run = runPendingJobs(env.deps);
    while (env.calls.length === 0) await new Promise((r) => setTimeout(r, 1));
    await deleteMeal(env.deps, mealId);
    release();
    const s = await run;
    assert.equal(s.stopReason, 'cancelled');
    const m = await env.deps.db.getFirstAsync<{ status: string; deleted_at: number | null; user_description: string | null }>(
      'SELECT status, deleted_at, user_description FROM meals WHERE id = ?',
      [mealId],
    );
    assert.equal(m?.status, 'cancelled');
    assert.notEqual(m?.deleted_at, null);
    assert.equal(m?.user_description, null);
    assert.equal(env.calls.length, 1);
    const j = await env.deps.db.getFirstAsync<{ state: string; result_json: string | null }>(
      'SELECT state, result_json FROM ai_jobs',
    );
    assert.deepEqual({ ...j }, { state: 'cancelled', result_json: null });
    assert.equal((await env.deps.files.listPhotos()).length, 0, '照片文件随删除清理');
  });

});

describe('识别未完成计数', () => {
  test('初次失败后补充说明成功，旧 failed_final 任务不再计入', async () => {
    env.enableAi();
    env.setResponder(async () => okCompletion('这不是 JSON'));
    await submitPhoto(env.deps, { ...await pickInput('failed.jpg', 'failed-op') });
    assert.equal((await runPendingJobs(env.deps)).failed, 1);
    assert.equal(await countFailedRecognition(env.deps.db), 1);

    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    env.clock.t += 60_000;
    const row = (await listActiveMeals(env.deps.db))[0]!;
    await queueMealCorrection(env.deps.db, {
      mealId: row.meal_id, jobId: 'correct-after-failure', description: '这是米饭',
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: (await env.deps.visionGateway?.identity())!,
    });
    assert.equal((await listActiveMeals(env.deps.db))[0]?.user_description, '这是米饭');
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual' })).completed, 1);
    assert.ok(JSON.stringify(env.calls.at(-1)?.body).includes('这是米饭'));
    const after = (await listActiveMeals(env.deps.db))[0]!;
    assert.equal(after.meal_status, 'completed');
    assert.equal(after.job_state, 'completed');
    assert.equal(await countFailedRecognition(env.deps.db), 0);
    await queueMealCorrection(env.deps.db, {
      mealId: row.meal_id, jobId: 'correct-edited', description: '这是糙米饭',
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: (await env.deps.visionGateway?.identity())!,
    });
    assert.equal((await listActiveMeals(env.deps.db))[0]?.user_description, '这是糙米饭');
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual' })).completed, 1);
    assert.ok(JSON.stringify(env.calls.at(-1)?.body).includes('这是糙米饭'));
  });
});

describe('Key 泄露自检', () => {

});

describe('删餐与传输启动仲裁', () => {
  async function authorizedMeal(name: string) {
    env.enableAi();
    return (await submitPhoto(env.deps, {
      ...await pickInput(name + '.jpg', name),
    })).mealId;
  }

  // Extra meals share the already verified Key instance.
  async function anotherMeal(name: string) {
    return (await submitPhoto(env.deps, {
      ...await pickInput(name + '.jpg', name),
    })).mealId;
  }

  function barrier() {
    let open!: () => void;
    const wait = new Promise<void>(resolve => { open = resolve; });
    return { wait, open };
  }

  function pauseAfterReservation() {
    const entered = barrier();
    const resume = barrier();
    let paused = false;
    env.deps.recovery = { permit: async () => ({
      check: async () => {
        if (!paused && await env.deps.db.getFirstAsync("SELECT 1 FROM job_request_attempts WHERE outcome='reserved'")) {
          paused = true;
          entered.open();
          await resume.wait;
        }
        return true;
      },
    }) };
    return { entered, resume };
  }

  const stateOf = (id: string) => env.deps.db.getFirstAsync<{
    state: string; deleted_at: number | null; remaining_requests: number; consent: string;
  }>(
    `SELECT j.state,m.deleted_at,c.remaining_requests,c.state AS consent
     FROM ai_jobs j JOIN meals m ON m.id=j.meal_id JOIN job_cost_consents c ON c.job_id=j.id
     WHERE m.id=?`, [id]);
  const outcomesOf = async (id: string) => (await env.deps.db.getAllAsync<{ outcome: string }>(
    'SELECT a.outcome FROM job_request_attempts a JOIN ai_jobs j ON j.id=a.job_id WHERE j.meal_id=? ORDER BY a.id', [id],
  )).map(row => row.outcome);

  test('删餐后晚到解析失败与送达不确定不恢复任务文本', { timeout: 5000 }, async () => {
    env.enableAi();
    for (const uncertain of [false, true]) {
      const id = await anotherMeal(uncertain ? 'late-uncertain' : 'late-invalid');
      await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE meal_id=?',
        ['{"task_description":"private","keep":1}', 'previous excerpt', id]);
      const entered = barrier();
      const resume = barrier();
      env.setResponder(async () => {
        entered.open();
        await resume.wait;
        if (uncertain) throw new Error('network unavailable');
        return okCompletion('late private invalid response');
      });
      const run = runPendingJobs(env.deps);
      try {
        await entered.wait;
        await deleteMeal(env.deps, id);
      } finally { resume.open(); await run; }
      const task = (await env.deps.db.getFirstAsync<{ state: string; result_json: string; raw_content_excerpt: string | null }>(
        'SELECT state,result_json,raw_content_excerpt FROM ai_jobs WHERE meal_id=?', [id]))!;
      assert.equal(task.state, 'cancelled');
      assert.deepEqual(JSON.parse(task.result_json), { keep: 1 });
      assert.equal(task.raw_content_excerpt, null);
      assert.deepEqual(await outcomesOf(id), ['reserved']);
      assert.equal((await stateOf(id))?.remaining_requests, 0);
    }
  });

  test('并发重复删同一餐只写一次墓碑且只结算一次预留', { timeout: 5000 }, async () => {
    const id = await authorizedMeal('delete-twice');
    const { entered, resume } = pauseAfterReservation();
    const run = runPendingJobs(env.deps);
    try {
      await entered.wait;
      await Promise.all([deleteMeal(env.deps, id), deleteMeal(env.deps, id)]);
    } finally { resume.open(); await run; }
    const snapshot = await env.deps.db.getFirstAsync<{ deleted_at: number; revision: number }>(
      'SELECT deleted_at,revision FROM meals WHERE id=?', [id],
    );
    assert.deepEqual({ ...snapshot }, { deleted_at: env.clock.t, revision: 2 });
    env.clock.t += 1;
    await deleteMeal(env.deps, id);
    await runPendingJobs(env.deps);
    assert.deepEqual(await env.deps.db.getFirstAsync('SELECT deleted_at,revision FROM meals WHERE id=?', [id]), snapshot);
    assert.equal((await stateOf(id))?.state, 'cancelled');
    assert.equal((await stateOf(id))?.remaining_requests, 1);
    assert.deepEqual(await outcomesOf(id), ['not_sent']);
    assert.equal(env.calls.length, 0);
  });

  test('删餐拦截不会阻止另一次用户确认的识别', { timeout: 5000 }, async () => {
    const id = await authorizedMeal('skip-first');
    env.clock.t += 1;
    const other = await anotherMeal('send-second');
    const { entered, resume } = pauseAfterReservation();
    const first = (await env.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=?', [id]))!;
    const run = runPendingJobs(env.deps, { targetJobId: first.id });
    try {
      await entered.wait;
      assert.equal((await stateOf(id))?.state, 'processing');
      await deleteMeal(env.deps, id);
    } finally { resume.open(); await run; }
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 1);
    assert.deepEqual(await outcomesOf(id), ['not_sent']);
    assert.deepEqual(await outcomesOf(other), ['succeeded']);
    assert.equal((await stateOf(other))?.state, 'completed');
  });

  test('删除事务失败会回滚，后续合法传输仍可启动', { timeout: 5000 }, async () => {
    const id = await authorizedMeal('delete-error');
    await env.deps.db.runAsync('UPDATE meals SET user_description=? WHERE id=?', ['rollback private note', id]);
    await env.deps.db.runAsync('UPDATE ai_jobs SET result_json=?,raw_content_excerpt=? WHERE meal_id=?',
      ['{"task_description":"rollback"}', 'rollback excerpt', id]);
    const { entered, resume } = pauseAfterReservation();
    const run = runPendingJobs(env.deps);
    try {
      await entered.wait;
      await env.deps.db.execAsync(`CREATE TEMP TRIGGER c21_delete_fail BEFORE UPDATE OF status ON meal_photos
        WHEN NEW.status='deleted' BEGIN SELECT RAISE(ABORT,'test deletion failed'); END;`);
      await assert.rejects(deleteMeal(env.deps, id), /test deletion failed/);
      assert.equal((await stateOf(id))?.deleted_at, null);
      assert.equal((await stateOf(id))?.state, 'processing');
      assert.equal((await env.deps.db.getFirstAsync<{ user_description: string | null }>('SELECT user_description FROM meals WHERE id=?', [id]))?.user_description, 'rollback private note');
      const task = await env.deps.db.getFirstAsync<{ result_json: string; raw_content_excerpt: string }>('SELECT result_json,raw_content_excerpt FROM ai_jobs WHERE meal_id=?', [id]);
      assert.equal(task?.result_json, '{"task_description":"rollback"}');
      assert.equal(task?.raw_content_excerpt, 'rollback excerpt');
      await env.deps.db.execAsync('DROP TRIGGER c21_delete_fail');
    } finally { resume.open(); await run; }
    assert.equal(env.calls.length, 1);
    assert.deepEqual(await outcomesOf(id), ['succeeded']);
  });

  test('启动查询失败时不发送，退款后下次可重试', { timeout: 5000 }, async () => {
    const id = await authorizedMeal('start-error');
    const db = env.deps.db;
    let faultInjected = false;
    env.deps.db = {
      ...db,
      transaction: task => db.transaction(tx => task({
        ...tx,
        getFirstAsync: (sql, params) => {
          if (!faultInjected && sql.includes('SELECT 1 FROM ai_jobs j JOIN meals m')) {
            faultInjected = true;
            // SQLite 真实执行并报错，外层仍使用真实 transaction/rollback。
            return tx.getFirstAsync('SELECT * FROM c21_missing_test_table');
          }
          return tx.getFirstAsync(sql, params);
        },
      })),
    };
    await runPendingJobs(env.deps);
    assert.equal(faultInjected, true);
    assert.equal(env.calls.length, 0);
    assert.equal((await stateOf(id))?.remaining_requests, 1);
    assert.deepEqual(await outcomesOf(id), ['not_sent']);
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 1);
    assert.deepEqual(await outcomesOf(id), ['not_sent', 'succeeded']);
  });

});
