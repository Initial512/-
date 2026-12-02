import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const archivedReplay = name => JSON.parse(readFileSync(new URL(`raw/${name}.json`, import.meta.url), 'utf8'));
const replay = archivedReplay('offline-requests');
const expectedSha256 = JSON.parse(readFileSync(new URL(
  '../../../backend/tests/fixtures/recognition-prompt-ab-sha256.json', import.meta.url), 'utf8'));
const summarizePath = fileURLToPath(new URL('summarize.mjs', import.meta.url));

function firstPair() {
  return structuredClone({
    mode: 'offline',
    cases: replay.cases.slice(0, 1),
    submissions: replay.submissions.slice(0, 2),
    enqueued: replay.enqueued.slice(0, 2),
    worker: replay.worker.slice(0, 2),
    wire: replay.wire,
  });
}

function summarize(t, data) {
  const dir = mkdtempSync(join(tmpdir(), 'recognition-ab-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const input = join(dir, 'requests.json');
  writeFileSync(input, JSON.stringify(data));
  const run = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', summarizePath, input],
    { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

function setDishes(event, names) {
  const result = JSON.parse(event.result.content);
  const [food] = result.food_items;
  result.food_items = names.map((display_name, i) => ({
    ...food, display_name, portion: { ...food.portion, group: `item-${i}`, region: `餐盘${i}` },
  }));
  event.result.content = JSON.stringify(result);
}

test('共享别名采用最大匹配，预测换序得分一致', t => {
  const data = firstPair();
  data.cases[0].labels = [['米饭', '主食'], ['面条', '主食']];
  setDishes(data.worker[0], ['主食', '米饭']);
  setDishes(data.worker[1], ['米饭', '主食']);
  const report = summarize(t, data);
  for (const row of report.rows) {
    assert.deepEqual({ correct: row.correct, misidentified: row.misidentified, missed: row.missed },
      { correct: 2, misidentified: [], missed: [] });
  }
  assert.deepEqual(report.A.quality, report.B.quality);
});

test('等量错认替换记录 B 新增的具体菜品', t => {
  const data = firstPair();
  data.cases[0].labels = [['米饭']];
  setDishes(data.worker[0], ['米饭', '西兰花']);
  setDishes(data.worker[1], ['米饭', '青菜']);
  const report = summarize(t, data);
  assert.equal(report.A.quality.misidentified, report.B.quality.misidentified);
  assert.equal(report.regressions.length, 1);
  assert.deepEqual(report.regressions[0].newMisidentified, ['青菜']);
  assert.deepEqual(report.regressions[0].newMissed, []);
});

test('A 漏煎蛋、B 漏米饭记录 B 新增漏认米饭', t => {
  const data = firstPair();
  data.cases[0].labels = [['米饭'], ['煎蛋']];
  setDishes(data.worker[0], ['米饭']);
  setDishes(data.worker[1], ['煎蛋']);
  const report = summarize(t, data);
  assert.equal(report.A.quality.missed, report.B.quality.missed);
  assert.equal(report.regressions.length, 1);
  assert.deepEqual(report.regressions[0].A.missed, ['煎蛋']);
  assert.deepEqual(report.regressions[0].newMissed, ['米饭']);
  assert.deepEqual(report.regressions[0].newMisidentified, []);
});

test('同名菜以出现次数比较新增错认和漏认', t => {
  const data = firstPair();
  data.cases[0].labels = [['米饭'], ['米饭'], ['煎蛋']];
  setDishes(data.worker[0], ['米饭', '苹果', '香蕉']);
  setDishes(data.worker[1], ['煎蛋', '苹果', '苹果']);
  const report = summarize(t, data);
  assert.equal(report.regressions.length, 1);
  assert.deepEqual(report.regressions[0].newMisidentified, ['苹果']);
  assert.deepEqual(report.regressions[0].newMissed, ['米饭']);
});

test('仍记录 B 丢失完整 JSON 或新增不可靠标记的配对', t => {
  const data = firstPair();
  data.cases[0].labels = [];
  setDishes(data.worker[0], []);
  setDishes(data.worker[1], []);
  const valid = JSON.parse(data.worker[1].result.content);

  data.worker[1].result.content = JSON.stringify({ ...valid, unreliable_image: true });
  let report = summarize(t, data);
  assert.equal(report.regressions.length, 1);
  assert.equal(report.regressions[0].B.unreliableImageMismatch, true);

  data.worker[1].result.content = '{broken';
  data.worker[1].final_state = 'failed';
  report = summarize(t, data);
  assert.equal(report.regressions.length, 1);
  assert.equal(report.regressions[0].A.jsonComplete, true);
  assert.equal(report.regressions[0].B.jsonComplete, false);
});

function assertExcludedPair(report) {
  assert.equal(report.paired.providerMs.A.n, 0);
  assert.equal(report.paired.providerMs.B.n, 0);
  assert.equal(report.paired.resultFrameMs.A.n, 0);
  assert.equal(report.paired.resultFrameMs.B.n, 0);
  assert.equal(report.validPairs, 0);
  assert.equal(report.submittedPairs, 1);
  assert.equal(report.A.submitted, 1);
  assert.equal(report.B.submitted, 1);
  for (const arm of [report.A, report.B]) {
    assert.equal(arm.providerMs.n, 0);
    assert.equal(arm.completionTokens.n, 0);
    assert.equal(arm.quality.accuracy, null);
  }
  assert.equal(report.regressions.length, 0);
}

test('实际同一提示词的两组不能形成有效配对', t => {
  const data = archivedReplay('offline-same-prompt');
  assert.deepEqual(data.worker.map(row => row.food_system_sha256), [expectedSha256.A, expectedSha256.A]);
  data.wire.B.systemSha256 = expectedSha256.B;
  const report = summarize(t, data);
  assertExcludedPair(report);
  assert.deepEqual(report.rows.map(row => row.promptVerification), ['verified', 'digest_mismatch']);
  assert.equal(report.B.json.complete, 1);
  assert.equal(report.B.json.rate, 1);
  assert.deepEqual(report.paired.json, {
    A: { complete: 0, denominator: 0, rate: null },
    B: { complete: 0, denominator: 0, rate: null },
    deltaComplete: 0, deltaPercentagePoints: null,
  });
});

test('两组提示词串组不能形成有效配对', t => {
  const data = archivedReplay('offline-swapped-prompts');
  assert.deepEqual(data.worker.map(row => row.food_system_sha256), [expectedSha256.B, expectedSha256.A]);
  const report = summarize(t, data);
  assertExcludedPair(report);
  assert.deepEqual(report.rows.map(row => row.promptVerification), ['digest_mismatch', 'digest_mismatch']);
});

test('缺少 Worker 摘要时排除配对，且保留原始故障', t => {
  const data = firstPair();
  delete data.worker[1].food_system_sha256;
  data.worker[1].result.finish_reason = 'length';
  const report = summarize(t, data);
  assertExcludedPair(report);
  assert.equal(report.B.json.truncated, 1);
  assert.equal(report.rows[1].promptVerification, 'missing_digest');
});

test('摘要正确但业务请求 ID 错配时排除配对', t => {
  const data = firstPair();
  const wrongId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  data.worker[1].request_id = wrongId;
  data.submissions[0].resultFrameMs = 400;
  data.submissions[1].resultFrameMs = 300;
  const report = summarize(t, data);
  assertExcludedPair(report);
  assert.deepEqual(report.unmatchedWorkerRequestIds, [wrongId]);
  assert.equal(report.rows[1].promptVerification, 'missing_worker');
});

test('同组两张不同照片交换客户端业务 ID 时仅排除这两对', t => {
  const data = structuredClone(replay);
  const [first, second] = data.submissions.filter(row => row.arm === 'A');
  assert.notEqual(first.jpegSha256, second.jpegSha256);
  const [firstId, secondId] = [first.requestId, second.requestId];
  for (const requestId of [firstId, secondId]) {
    assert.equal(data.worker.find(row => row.request_id === requestId).food_system_sha256, expectedSha256.A);
  }
  first.requestId = secondId;
  second.requestId = firstId;
  const report = summarize(t, data);
  assert.equal(report.validPairs, 6);
  assert.equal(report.submittedPairs, 8);
  assert.equal(report.paired.providerMs.A.n, 6);
  assert.equal(report.paired.providerMs.B.n, 6);
  assert.deepEqual(report.unmatchedWorkerRequestIds, []);
  assert.deepEqual(report.enqueueMismatches, [
    { caseId: first.caseId, arm: 'A', operationId: first.operationId, requestId: secondId, enqueuedRequestId: firstId },
    { caseId: second.caseId, arm: 'A', operationId: second.operationId, requestId: firstId, enqueuedRequestId: secondId },
  ]);
  assert.equal(report.rows.find(row => row.operationId === first.operationId).correct, 1);
  assert.equal(report.rows.find(row => row.operationId === second.operationId).correct, 2);
  assert.equal(report.A.json.complete, 4);
  assert.equal(report.B.json.complete, 4);
});

test('第二张 A 图重复上报第一张的业务 ID 时只排除第二对', t => {
  const normal = summarize(t, replay);
  assert.equal(normal.validPairs, 8);
  const data = structuredClone(replay);
  const [first, second] = data.submissions.filter(row => row.arm === 'A');
  assert.notEqual(first.jpegSha256, second.jpegSha256);
  const enqueued = data.enqueued.find(row => row.operation_id === second.operationId);
  assert.equal(second.requestId, enqueued.request_id);
  second.requestId = first.requestId;

  const report = summarize(t, data);
  assert.equal(report.submittedPairs, 8);
  assert.equal(report.validPairs, 7);
  assert.deepEqual(report.enqueueMismatches, [{
    caseId: second.caseId, arm: 'A', operationId: second.operationId,
    requestId: first.requestId, enqueuedRequestId: enqueued.request_id,
  }]);
  assert.deepEqual(report.unmatchedWorkerRequestIds, []);
  const a1 = report.rows.find(row => row.operationId === first.operationId);
  const a2 = report.rows.find(row => row.operationId === second.operationId);
  assert.equal(a1.promptVerification, 'verified');
  assert.equal(a2.enqueueVerification, 'request_id_mismatch');
  assert.equal(a2.foodSystemSha256, expectedSha256.A);
  assert.equal(a2.correct, normal.rows.find(row => row.operationId === second.operationId).correct);
  for (const arm of ['A', 'B']) {
    assert.equal(report[arm].submitted, 8);
    assert.equal(report[arm].withWorker, 8);
    assert.equal(report.paired.providerMs[arm].n, 7);
    assert.deepEqual(report[arm].json, normal[arm].json);
  }
  assert.deepEqual(report.paired.json, {
    A: { complete: 3, denominator: 7, rate: 3 / 7 },
    B: { complete: 3, denominator: 7, rate: 3 / 7 },
    deltaComplete: 0, deltaPercentagePoints: 0,
  });
});

test('缺少服务端入队记录时不凭客户端 ID 采信 Worker，保留原始提交', t => {
  const data = firstPair();
  const [submitted] = data.submissions;
  data.enqueued.shift();
  const report = summarize(t, data);
  assertExcludedPair(report);
  assert.equal(report.rows[0].enqueueVerification, 'missing_enqueue');
  assert.deepEqual(report.unmatchedWorkerRequestIds, [submitted.requestId]);
  assert.equal(report.A.json.responseMissing, 1);
  assert.equal(report.A.json.complete, 0);
});

test('未到达 Worker 的超时仍计入提交、失败及 JSON 完整率分母', t => {
  const data = firstPair();
  data.worker.shift();
  data.submissions[0].clientTimeout = true;
  const report = summarize(t, data);
  assertExcludedPair(report);
  assert.equal(report.rows[0].enqueueVerification, 'verified');
  assert.equal(report.rows[0].promptVerification, 'missing_worker');
  assert.equal(report.A.withWorker, 0);
  assert.equal(report.A.json.timeout, 1);
  assert.equal(report.A.json.clientTimeout, 1);
  assert.equal(report.A.json.responseMissing, 1);
  assert.equal(report.A.json.rate, 0);
  assert.equal(report.B.json.rate, 1);
});

test('客户端未取得业务 ID 时保留可信服务端结果和客户端超时', t => {
  const data = firstPair();
  data.submissions[0].requestId = null;
  data.submissions[0].clientTimeout = true;
  const report = summarize(t, data);
  assertExcludedPair(report);
  assert.equal(report.rows[0].enqueueVerification, 'missing_client_request_id');
  assert.equal(report.A.withWorker, 1);
  assert.equal(report.A.json.complete, 1);
  assert.equal(report.A.json.clientTimeout, 1);
});

test('有效配对从 Worker 请求 ID 对齐，单次摘要错配只排除当对', t => {
  const data = structuredClone(replay);
  data.worker.reverse();
  const all = summarize(t, data);
  assert.equal(all.validPairs, 8);
  assert.deepEqual(all.paired.json, {
    A: { complete: 4, denominator: 8, rate: 0.5 },
    B: { complete: 4, denominator: 8, rate: 0.5 },
    deltaComplete: 0, deltaPercentagePoints: 0,
  });
  assert.deepEqual(all.expectedPromptSha256, expectedSha256);
  const wrong = data.worker.find(row => row.request_id === data.submissions[1].requestId);
  wrong.food_system_sha256 = expectedSha256.A;
  const partial = summarize(t, data);
  assert.equal(partial.validPairs, 7);
  assert.equal(partial.paired.providerMs.A.n, 7);
  assert.equal(partial.paired.providerMs.B.n, 7);
  assert.equal(partial.B.promptVerification.digest_mismatch, 1);
  assert.equal(partial.B.submitted, 8);
  assert.equal(partial.B.json.rate, all.B.json.rate);
});

test('版本 JSON 完整率只计正确配对，全量仍计错组和超时', t => {
  const data = structuredClone(replay);
  const [firstB, secondB] = data.submissions.filter(row => row.arm === 'B');
  const truncated = data.worker.find(row => row.request_id === firstB.requestId);
  truncated.result.finish_reason = 'length';
  truncated.final_state = 'failed';
  const wrong = data.worker.find(row => row.request_id === secondB.requestId);
  wrong.food_system_sha256 = expectedSha256.A;
  const report = summarize(t, data);
  assert.equal(report.validPairs, 7);
  assert.equal(report.B.promptVerification.digest_mismatch, 1);
  assert.equal(report.A.submitted, 8);
  assert.equal(report.B.submitted, 8);
  assert.equal(report.A.json.complete, 4);
  assert.equal(report.B.json.complete, 3);
  assert.equal(report.B.json.truncated, 2);
  assert.equal(report.A.json.timeout, 1);
  assert.equal(report.B.json.timeout, 1);
  assert.deepEqual(report.paired.json, {
    A: { complete: 3, denominator: 7, rate: 3 / 7 },
    B: { complete: 2, denominator: 7, rate: 2 / 7 },
    deltaComplete: -1, deltaPercentagePoints: -100 / 7,
  });
});

test('实测导入使用同一请求级摘要门槛', t => {
  const data = structuredClone(replay);
  data.mode = 'live';
  data.cases = data.cases.slice(0, 3);
  data.submissions = data.submissions.slice(0, 6);
  data.enqueued = data.enqueued.slice(0, 6);
  data.worker = data.worker.slice(0, 6);
  for (const [i, photo] of data.cases.entries()) {
    photo.tags = [['single'], ['multi'], ['low-light']][i];
    photo.source = 'synthetic test input';
    photo.labelSource = 'fixture';
    photo.sourceSha256 = photo.sha256;
  }
  data.worker[1].food_system_sha256 = expectedSha256.A;
  const report = summarize(t, data);
  assert.equal(report.validPairs, 2);
  assert.equal(report.A.submitted, 3);
  assert.equal(report.B.promptVerification.digest_mismatch, 1);
});
