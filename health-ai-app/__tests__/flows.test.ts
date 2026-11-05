/**
 * 端到端用例（Node 环境）：真实 SQLite + 真实文件系统 + 替身 fetch。
 * 这些测试证明本地逻辑正确，不能替代真机与真实 DeepSeek 调用验证。
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { runPendingJobs } from '../src/application/jobRunner.ts';
import { deleteMeal, scanForKeyLeak } from '../src/application/keyAndMaintenance.ts';
import { submitPhoto, type SubmitPhotoInput } from '../src/application/submitPhoto.ts';
import { getLogEntries } from '../src/infrastructure/logging/logger.ts';
import { thumbRelativePath } from '../src/infrastructure/photos/photoStore.ts';
import { authorizeJobs, claimNextJob, countFailedRecognition, listActiveMeals, queueMealCorrection, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import {
  TEST_KEY,
  VALID_RECOGNITION,
  hangUntilAborted,
  makeEnv,
  okCompletion,
  openNodeDb,
  startupRecovery,
  writeFakePhoto,
  type TestEnv,
} from './helpers/nodeAdapters.ts';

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
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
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
    assert.equal(s.stopReason, 'no_key');
    assert.equal(env.calls.length, 0);
    assert.equal((await jobRow()).job_state, 'queued');
  });

  test('离线：保留队列；恢复网络后补做成功', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    env.online.v = false;
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'offline');
    assert.equal(env.calls.length, 0);
    assert.equal((await jobRow()).job_state, 'queued');
    env.online.v = true;
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
  });

  test('请求中途断网后送达不确定，需重新确认后才能重试', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    env.setResponder(async () => {
      throw new TypeError('Network request failed');
    });
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'network_error');
    let row = await jobRow();
    assert.equal(row.job_state, 'queued');
    assert.equal(row.last_error_class, 'network');
    assert.equal(row.consent_state, 'delivery_uncertain');

    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    assert.equal((await runPendingJobs(env.deps)).processed, 0, '送达不确定不得自动重试');
    await authorizeJobs(env.deps.db, [row.job_id], (await env.deps.keys.verifiedInstance())!, env.clock.t, 'manual');
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    row = await jobRow();
    assert.equal(row.attempts, 1);
  });

  test('无效 Key (401)：暂停自动调用；替换 Key 后须重新确认费用', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    env.setResponder(async () => ({ status: 401, body: '{"error":{"message":"Authentication Fails"}}' }));
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
    assert.equal((await runPendingJobs(env.deps)).stopReason, 'key_paused');
    assert.equal(env.calls.length, 1, '暂停后不应再调用');
    const row = await jobRow();
    assert.equal(row.attempts, 0);
    assert.equal(row.last_error_class, 'auth');

    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    await env.deps.keys.save('sk-newkey00000000000000000000000002');
    await env.deps.keys.markVerified(env.clock.t);
    await setKeyPauseReason(env.deps.db, null);
    assert.equal((await runPendingJobs(env.deps)).completed, 0);
    await authorizeJobs(env.deps.db, [row.job_id], (await env.deps.keys.verifiedInstance())!, env.clock.t, 'manual');
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    assert.equal(env.calls[1]?.headers.Authorization, 'Bearer sk-newkey00000000000000000000000002');
  });

  test('持续 429：总共最多 3 次调用后 failed_final', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    env.setResponder(async () => ({ status: 429, body: '{"error":{"message":"Rate limit"}}' }));
    for (let i = 0; i < 6; i++) {
      await runPendingJobs(env.deps);
      env.clock.t += 60 * 60_000;
    }
    assert.equal(env.calls.length, 3);
    const row = await jobRow();
    assert.equal(row.job_state, 'failed_final');
    assert.equal(row.attempts, 3);
  });

  test('响应超时 → timeout，送达不确定且不自动重试', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    env.setResponder(async (_c, signal) => hangUntilAborted(signal));
    await runPendingJobs(env.deps, { timeoutMs: 30 });
    const row = await jobRow();
    assert.equal(row.last_error_class, 'timeout');
    assert.equal(row.job_state, 'queued');
    assert.equal(row.consent_state, 'delivery_uncertain');
  });

  test('取消已发出的请求 → 送达不确定且不自动重试', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    env.setResponder(async (_c, signal) => hangUntilAborted(signal));
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);
    const s = await runPendingJobs(env.deps, { signal: ac.signal });
    assert.equal(s.stopReason, 'cancelled');
    const row = await jobRow();
    assert.equal(row.job_state, 'queued');
    assert.equal(row.attempts, 1);
    assert.equal(row.consent_state, 'delivery_uncertain');
  });

  test('照片文件丢失：不调用 API，标记 photo_missing / failed_final', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    await env.deps.files.remove((await jobRow()).relative_path);
    await runPendingJobs(env.deps);
    assert.equal(env.calls.length, 0);
    const row = await jobRow();
    assert.equal(row.job_state, 'failed_final');
    assert.equal(row.last_error_class, 'photo_missing');
    assert.equal(row.photo_status, 'missing');
  });

  test('模型输出不合规：failed_final + 保存脱敏原文片段，不写结果', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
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
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    const { mealId } = await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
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
    assert.equal(s.discarded, 1);
    const m = await env.deps.db.getFirstAsync<{ status: string; deleted_at: number | null }>(
      'SELECT status, deleted_at FROM meals WHERE id = ?',
      [mealId],
    );
    assert.equal(m?.status, 'cancelled');
    assert.notEqual(m?.deleted_at, null);
    const j = await env.deps.db.getFirstAsync<{ state: string; result_json: string | null }>(
      'SELECT state, result_json FROM ai_jobs',
    );
    assert.deepEqual({ ...j }, { state: 'cancelled', result_json: null });
    assert.equal((await env.deps.files.listPhotos()).length, 0, '照片文件随删除清理');
  });

  test('冷启动恢复：中断的 processing 任务重新排队并补做；孤儿照片被清理', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    await submitPhoto(env.deps, { ...await pickInput(), recognizeWithConsent: true });
    await claimNextJob(env.deps.db, env.clock.t, (await env.deps.keys.verifiedInstance())!, true); // 模拟请求途中进程被杀
    await env.deps.files.copyIn(await writeFakePhoto(env.srcDir, 'orphan.jpg'), 'photos/orphan-0000.jpg');
    // 模拟复制后、压缩前进程被杀：tmp 残留也必须进入启动孤儿扫描。
    await env.deps.files.copyIn(await writeFakePhoto(env.srcDir, 'orphan-tmp.jpg'), 'photos/tmp/orphan.jpg');

    env.nodeDb.close();
    const reopened = await openNodeDb(env.dbPath);
    const deps2 = { ...env.deps, db: reopened.db };
    const rec = await startupRecovery(deps2);
    // purged：软删除残留回收；本用例没有已删除餐食，所以是 0
    assert.deepEqual(rec, { recovered: 1, orphansRemoved: 2, purged: 0 });
    assert.equal((await runPendingJobs(deps2)).completed, 1);
    reopened.close();
  });
});

describe('识别未完成计数', () => {
  test('初次失败后补充说明成功，旧 failed_final 任务不再计入', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.keys.markVerified(env.clock.t);
    env.setResponder(async () => okCompletion('这不是 JSON'));
    await submitPhoto(env.deps, { ...await pickInput('failed.jpg', 'failed-op'), recognizeWithConsent: true });
    assert.equal((await runPendingJobs(env.deps)).failed, 1);
    assert.equal(await countFailedRecognition(env.deps.db), 1);

    env.setResponder(async () => okCompletion(VALID_RECOGNITION));
    env.clock.t += 60_000;
    const row = (await listActiveMeals(env.deps.db))[0]!;
    await queueMealCorrection(env.deps.db, {
      mealId: row.meal_id, jobId: 'correct-after-failure', description: '这是米饭',
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: (await env.deps.keys.verifiedInstance())!,
    });
    assert.equal((await runPendingJobs(env.deps, { trigger: 'manual' })).completed, 1);
    const after = (await listActiveMeals(env.deps.db))[0]!;
    assert.equal(after.meal_status, 'completed');
    assert.equal(after.job_state, 'completed');
    assert.equal(await countFailedRecognition(env.deps.db), 0);
  });
});

describe('Key 泄露自检', () => {
  test('完整流程（含失败与错误回显）后 SQLite 与日志中均无 Key 原文', async () => {
    await env.deps.keys.save(TEST_KEY);
    await submitPhoto(env.deps, await pickInput());
    env.setResponder(async () => ({
      status: 401,
      body: JSON.stringify({ error: { message: `invalid key ${TEST_KEY}` } }),
    }));
    await runPendingJobs(env.deps);
    const r = await scanForKeyLeak(env.deps);
    assert.ok(r);
    assert.ok(r.scannedTables >= 4);
    assert.deepEqual(r.hits, []);
    assert.ok(!JSON.stringify(getLogEntries()).includes(TEST_KEY));
  });

  test('阳性对照：人为写入 Key 时自检能发现', async () => {
    await env.deps.keys.save(TEST_KEY);
    await env.deps.db.runAsync('INSERT INTO app_settings (key, value) VALUES (?, ?)', ['oops', `x${TEST_KEY}x`]);
    const r = await scanForKeyLeak(env.deps);
    assert.deepEqual(r?.hits, ['sqlite:app_settings.value']);
  });
});
