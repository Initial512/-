import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseProviderFoodRecognition, stripCodeFence } from '../../../src/infrastructure/deepseek/foodRecognition.ts';

const path = name => new URL(name, import.meta.url);
const read = name => readFileSync(path(name));
const decode = raw => raw.toString('utf8').trimEnd().split('\n').map(line => JSON.parse(line));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const planBytes = read('plan.json');
const plan = JSON.parse(planBytes);
const previousBytes = read('../central-meal-v2-focused-retest-2026-12-03/evidence/journal.jsonl');
assert.equal(sha(previousBytes), plan.priorFocusedJournalSha256);
const priorOnly = process.argv.includes('--prior-only');
const previous = decode(previousBytes);
const actualBytes = priorOnly ? null : read('evidence/journal.jsonl');
const actual = actualBytes ? decode(actualBytes) : [];
if (!priorOnly) {
  const [opening] = actual;
  assert.equal(opening.planSha256, sha(planBytes));
  assert.equal(opening.approvalSha256, sha(read('approval.json')));
  assert.equal(opening.maxCalls, plan.maxCalls);
  assert.equal(opening.maxNanoCny, plan.totalReserveNanoCny);
  assert.equal(sha(actualBytes), read('evidence/server-journal-sha256.txt').toString('utf8').split(/\s+/)[0]);
}

const attempts = actual.filter(row => row.event === 'attempt');
const results = actual.filter(row => row.event === 'result');
const preflight = actual.find(row => row.event === 'preflight');
const closed = actual.find(row => row.event === 'closed');
assert(attempts.length <= plan.maxCalls);
assert.equal(new Set(attempts.map(row => row.operation)).size, attempts.length);
assert.equal(new Set(results.map(row => row.operation)).size, results.length);
assert(results.every(row => attempts.some(attempt => attempt.operation === row.operation)));
if (attempts.length) assert.equal(preflight?.sufficient, true);
if (closed) assert.equal(closed.attempts, attempts.length);

function contentChecks(caseId, mealName, centralMeal) {
  if (!centralMeal) return null;
  const { dishes, analysis } = centralMeal;
  const omitsUtensils = !/勺|匙|餐刀|餐叉|刀叉|叉子|刀子|筷|餐具/.test(analysis);
  if (caseId === 'CN-015') return { beefNoodlesNamed: /牛肉.*面/.test(mealName), singleDishNotSplit: dishes.length === 0, omitsUtensils };
  if (caseId === 'CN-027') return { garnishesNotListed: !dishes.some(name => /花生|芝麻/.test(name)), omitsUtensils };
  assert.equal(caseId, 'HD-009');
  const expected = [/茄汁.*豆|焗豆|^豆子$/, /薯条/, /香肠/];
  const separatelyListed = dishes.length === expected.length
    && expected.every(pattern => dishes.filter(name => pattern.test(name)).length === 1)
    && dishes.every(name => expected.some(pattern => pattern.test(name)));
  return { separatelyListed, omitsUtensils };
}

function capture(attempt, log, side) {
  const result = log.find(row => row.event === 'result' && row.operation === attempt.operation);
  const raw = result?.rawBodyBase64 ? Buffer.from(result.rawBodyBase64, 'base64') : null;
  let envelope;
  if (raw) {
    assert.equal(raw.toString('base64'), result.rawBodyBase64);
    assert.equal(sha(raw), result.digest);
    writeFileSync(path(`${side}/${attempt.caseId}-provider.json`), raw);
    try { envelope = JSON.parse(raw); } catch { /* Keep exact bytes in the archive. */ }
  }
  const choice = envelope?.choices?.[0];
  const content = typeof choice?.message?.content === 'string' ? choice.message.content : null;
  if (content !== null) writeFileSync(path(`${side}/${attempt.caseId}-content.json`), content);
  const client = content === null ? null : parseProviderFoodRecognition(content);
  const parsed = client?.ok ? JSON.parse(stripCodeFence(content)) : null;
  const centralMeal = client?.ok ? client.value.central_meal ?? null : null;
  const finishReason = choice?.finish_reason ?? null;
  const complete = result?.status === 200 && !result.error && envelope?.model === plan.model
    && finishReason !== 'length' && client?.ok === true && parsed.format === 'central-meal-v2';
  const checks = complete ? contentChecks(attempt.caseId, parsed.meal_name, centralMeal) : null;
  return { operation: attempt.operation, submittedAtUnixMs: attempt.unixMs, promptSha256: attempt.promptSha256,
    providerMs: raw ? result.elapsedMs : null, attemptElapsedMs: result?.elapsedMs ?? null, finishReason,
    httpStatus: result?.status ?? null, transportFailure: result?.error ?? (result ? null : 'unresolved'),
    rawResponseSha256: result?.digest ?? null, contentSha256: content === null ? null : sha(content),
    client: client === null ? null : client.ok ? { ok: true, format: parsed.format, unreliableImage: client.value.unreliable_image }
      : { ok: false, reason: client.reason }, complete,
    mealName: parsed?.meal_name ?? null, centralMeal, checks,
    contentPassed: checks === null ? null : Object.values(checks).every(Boolean),
    usage: envelope?.usage ?? null, estimatedPeakNanoCny: result?.estimatedPeakNanoCny ?? null,
    unresolvedReserveNanoCny: result ? result.unresolvedReserveNanoCny ?? 0 : attempt.reserveNanoCny };
}

mkdirSync(path('previous'), { recursive: true });
if (!priorOnly) mkdirSync(path('revised'), { recursive: true });
const rows = plan.requests.map((request, index) => {
  const beforeAttempt = previous.find(row => row.event === 'attempt' && row.operation === request.priorOperation);
  const { caseId, jpegSha256, width, height, wireWithoutSystemSha256 } = request;
  assert.equal(beforeAttempt.promptSha256, request.priorPromptSha256);
  for (const key of ['caseId', 'width', 'height', 'jpegSha256', 'wireWithoutSystemSha256']) {
    assert.equal(beforeAttempt[key], request[key]);
  }
  assert.equal(sha(read(`inputs/${caseId}/upload.jpg`)), jpegSha256);
  assert.equal(sha(read('inputs/food-system.txt')), request.promptSha256);
  const before = capture(beforeAttempt, previous, 'previous');
  const old = `../central-meal-v2-focused-retest-2026-12-03/revised/${caseId}`;
  assert.equal(sha(read(`${old}-provider.json`)), before.rawResponseSha256);
  assert.equal(sha(read(`${old}-content.json`)), before.contentSha256);
  const afterAttempt = attempts[index];
  if (afterAttempt) for (const [key, value] of Object.entries(request)) assert.equal(afterAttempt[key], value, `${caseId} ${key}`);
  const after = afterAttempt ? capture(afterAttempt, actual, 'revised') : null;
  const changeMs = Number.isFinite(before.providerMs) && Number.isFinite(after?.providerMs)
    ? after.providerMs - before.providerMs : null;
  return { caseId, jpegSha256, width, height, wireWithoutSystemSha256, before, after, changeMs };
});

if (priorOnly) {
  assert.deepEqual(rows.map(row => row.before.complete), [true, true, true]);
  assert.deepEqual(rows.map(row => row.before.contentPassed), [false, false, true]);
}
const estimatedPeakNanoCny = results.reduce((sum, row) => sum + (row.estimatedPeakNanoCny ?? 0), 0);
const unresolvedReserveNanoCny = rows.reduce((sum, row) => sum + (row.after?.unresolvedReserveNanoCny ?? 0), 0);
if (closed) {
  assert.equal(closed.estimatedPeakNanoCny, estimatedPeakNanoCny);
  assert.equal(closed.unresolvedReserveNanoCny, unresolvedReserveNanoCny);
}
assert(estimatedPeakNanoCny + unresolvedReserveNanoCny <= plan.totalReserveNanoCny);
const count = (side, field) => rows.filter(row => row[side]?.[field]).length;
console.log(JSON.stringify({ planned: plan.maxCalls, submitted: attempts.length,
  clientComplete: { previous: count('before', 'complete'), revised: count('after', 'complete') },
  contentPassed: { previous: count('before', 'contentPassed'), revised: count('after', 'contentPassed') },
  journalSha256: actualBytes ? sha(actualBytes) : null,
  budget: { authorizedNanoCny: plan.totalReserveNanoCny, preflight, closed, estimatedPeakNanoCny, unresolvedReserveNanoCny },
  rows }, null, 2));
