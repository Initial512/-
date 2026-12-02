import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFoodRecognition } from '../../../health-ai-app/src/infrastructure/deepseek/foodRecognition.ts';
import { unestimatedFoods } from '../../../health-ai-app/src/domain/recognition/foodRecognition.ts';
import { estimateRecognizedMeal } from '../../../health-ai-app/src/domain/recognition/portionValidation.ts';

const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert(['live', 'offline'].includes(data.mode));
const { cases, submissions, enqueued = [], worker } = data;
const expectedPromptSha256 = JSON.parse(readFileSync(new URL(
  '../../../backend/tests/fixtures/recognition-prompt-ab-sha256.json', import.meta.url), 'utf8'));
for (const arm of ['A', 'B']) assert.match(expectedPromptSha256[arm], /^[a-f0-9]{64}$/);
assert.notEqual(expectedPromptSha256.A, expectedPromptSha256.B);
const finite = Number.isFinite;
const count = (rows, key) => rows.filter(row => row[key]).length;
const ratio = (a, b) => b ? a / b : null;

function indexBy(items, key) {
  const index = new Map();
  for (const item of items) {
    assert(typeof item[key] === 'string' && item[key].length > 0, `Missing ${key}`);
    assert(!index.has(item[key]), `Duplicate ${key}: ${item[key]}`);
    index.set(item[key], item);
  }
  return index;
}

function percentiles(values) {
  const ordered = values.filter(finite).sort((a, b) => a - b);
  const n = ordered.length;
  const at = p => n ? ordered[Math.ceil(p * n) - 1] : null;
  return { n, p50: at(0.5), p95: at(0.95) };
}

function delta(a, b) {
  return finite(a) && finite(b)
    ? { change: b - a, percent: a ? (b - a) / a * 100 : null }
    : { change: null, percent: null };
}

const normalize = name => name.normalize('NFKC').trim().toLowerCase();
function score(labels, predictions) {
  const dishes = [...predictions].sort();
  const names = dishes.map(normalize);
  const aliases = labels.map(label => new Set(label.map(normalize)));
  const assigned = labels.map(() => -1);

  // Reassign an earlier prediction when it can take another label.
  function match(prediction, visited) {
    for (const [index, label] of aliases.entries()) {
      if (visited.has(index) || !label.has(names[prediction])) continue;
      visited.add(index);
      if (assigned[index] === -1 || match(assigned[index], visited)) {
        assigned[index] = prediction;
        return true;
      }
    }
    return false;
  }
  for (const index of dishes.keys()) match(index, new Set());
  const matched = new Set(assigned.filter(prediction => prediction !== -1));
  return {
    correct: matched.size,
    misidentified: dishes.filter((_, index) => !matched.has(index)),
    missed: labels.filter((_, index) => assigned[index] === -1).map(label => label[0]),
  };
}

function addedNames(before, after) {
  const remaining = new Map();
  for (const name of before.map(normalize)) remaining.set(name, (remaining.get(name) ?? 0) + 1);
  return after.filter(name => {
    const key = normalize(name);
    const available = remaining.get(key) ?? 0;
    if (!available) return true;
    remaining.set(key, available - 1);
    return false;
  });
}

indexBy(cases, 'id');
if (data.mode === 'live') {
  indexBy(cases, 'sha256');
  for (const photo of cases) {
    assert(typeof photo.source === 'string' && photo.source.trim());
    assert(/^[a-f0-9]{64}$/.test(photo.sourceSha256));
    assert(typeof photo.labelSource === 'string' && photo.labelSource.trim());
    assert(typeof photo.unreliableImage === 'boolean');
  }
  for (const tag of ['single', 'multi', 'low-light']) {
    assert(cases.some(photo => photo.tags.includes(tag)), `No labeled ${tag} photos`);
  }
}
const backend = indexBy(worker, 'request_id');
const enqueuedByOperation = indexBy(enqueued, 'operation_id');
const enqueuedByRequest = indexBy(enqueued, 'request_id');
const submittedByOperation = indexBy(submissions, 'operationId');
const unmatchedWorkerRequestIds = [...backend.keys()]
  .filter(id => !submittedByOperation.has(enqueuedByRequest.get(id)?.operation_id)).sort();
assert(submissions.length <= cases.length * 2);

const rows = submissions.map((submission, index) => {
  const photo = cases[Math.floor(index / 2)];
  const arm = ['A', 'B', 'B', 'A'][index % 4];
  assert(submission.arm === arm && submission.caseId === photo.id, `Unexpected order at submission ${index + 1}`);
  assert(/^[a-f0-9]{64}$/.test(photo.sha256));
  assert.equal(submission.jpegSha256, photo.sha256);
  for (const dimension of ['width', 'height']) {
    assert(Number.isInteger(photo[dimension]) && photo[dimension] > 0 && photo[dimension] <= 1280);
    assert.equal(submission[dimension], photo[dimension]);
  }
  assert(Array.isArray(photo.labels) && photo.labels.every(
    aliases => Array.isArray(aliases) && aliases.length > 0 && aliases.every(alias => typeof alias === 'string' && alias.trim()),
  ));
  const { requestId } = submission;
  assert(requestId === null || (typeof requestId === 'string' && requestId.length > 0), 'Missing requestId');
  const enqueuedRequestId = enqueuedByOperation.get(submission.operationId)?.request_id ?? null;
  let enqueueVerification = 'verified';
  if (enqueuedRequestId === null) enqueueVerification = 'missing_enqueue';
  else if (requestId === null) enqueueVerification = 'missing_client_request_id';
  else if (enqueuedRequestId !== requestId) enqueueVerification = 'request_id_mismatch';

  // Attribute raw Worker outcomes by the server's mapping, including invalid pairs.
  const event = backend.get(enqueuedRequestId);
  if (event) assert(event.event === 'worker_finished' && event.kind === 'recognition');
  const foodSystemSha256 = event?.food_system_sha256 ?? null;
  let promptVerification = 'unverified_enqueue';
  if (enqueueVerification === 'verified') {
    if (!event) promptVerification = 'missing_worker';
    else if (!foodSystemSha256) promptVerification = 'missing_digest';
    else promptVerification = foodSystemSha256 === expectedPromptSha256[arm] ? 'verified' : 'digest_mismatch';
  }
  for (const value of [event?.provider_latency_ms, submission.resultFrameMs]) {
    assert(value == null || (finite(value) && value >= 0), 'Invalid timing');
  }
  if (promptVerification === 'verified' && finite(submission.resultFrameMs)) {
    assert(event.final_state === 'succeeded', 'Unmatched result frame');
  }
  const result = event?.result;
  const finishReason = result?.finish_reason ?? null;
  const truncated = finishReason === 'length';
  const parsed = !truncated && typeof result?.content === 'string'
    ? parseFoodRecognition(result.content, { requirePortion: true }) : null;
  const providerTimeout = event?.provider_error === 'timeout' || event?.error_code === 'provider_timeout';
  const clientTimeout = submission.clientTimeout === true;
  const invalidJson = parsed?.ok === false && parsed.reason === '不是合法 JSON';
  const validationFailed = parsed?.ok === false && !invalidJson;
  const jsonComplete = parsed?.ok === true;
  const recognition = jsonComplete && event?.final_state === 'succeeded' ? estimateRecognizedMeal(parsed.value) : null;
  const dishes = recognition && !recognition.unreliable_image
    ? [...recognition.food_items, ...unestimatedFoods(recognition)].map(item => item.display_name)
    : [];
  const usage = result?.usage;
  if (promptVerification === 'verified' && finite(submission.providerMs) && finite(event.provider_latency_ms)) {
    assert.equal(submission.providerMs, event.provider_latency_ms, `Provider timing mismatch for ${requestId}`);
  }
  return {
    caseId: photo.id, arm, operationId: submission.operationId, requestId,
    enqueuedRequestId, enqueueVerification, foodSystemSha256, promptVerification,
    providerMs: event?.provider_latency_ms ?? null, resultFrameMs: submission.resultFrameMs ?? null,
    completionTokens: usage?.completion_tokens ?? null, promptCacheHitTokens: usage?.prompt_cache_hit_tokens ?? null,
    promptCacheMissTokens: usage?.prompt_cache_miss_tokens ?? null, finishReason, workerState: event?.final_state ?? null,
    jsonComplete, timeout: providerTimeout || clientTimeout, providerTimeout, clientTimeout, truncated,
    invalidJson, validationFailed, responseMissing: !truncated && parsed === null,
    validationError: validationFailed ? parsed.reason : null,
    unreliableImageMismatch: recognition !== null && recognition.unreliable_image !== photo.unreliableImage,
    ...score(photo.labels, dishes),
  };
});

const enqueueMismatches = rows.filter(row => row.enqueueVerification === 'request_id_mismatch')
  .map(({ caseId, arm, operationId, requestId, enqueuedRequestId }) =>
    ({ caseId, arm, operationId, requestId, enqueuedRequestId }));
const submittedPairs = [...Map.groupBy(rows, row => row.caseId).values()]
  .filter(pair => pair.length === 2);
const validPairs = submittedPairs.filter(pair => pair.every(row =>
  row.enqueueVerification === 'verified' && row.promptVerification === 'verified'))
  .map(pair => pair.sort((a, b) => a.arm.localeCompare(b.arm)));

function group(arm) {
  const submitted = rows.filter(row => row.arm === arm);
  const results = validPairs.map(pair => pair[arm === 'A' ? 0 : 1]);
  const correct = results.reduce((n, row) => n + row.correct, 0);
  const misidentified = results.reduce((n, row) => n + row.misidentified.length, 0);
  const missed = results.reduce((n, row) => n + row.missed.length, 0);
  const finishReasons = Object.create(null);
  for (const row of submitted) {
    const reason = row.finishReason ?? 'unavailable';
    finishReasons[reason] = (finishReasons[reason] ?? 0) + 1;
  }
  const hit = results.filter(row => finite(row.promptCacheHitTokens));
  const complete = count(submitted, 'jsonComplete');
  const enqueueVerification = { verified: 0, missing_enqueue: 0, missing_client_request_id: 0, request_id_mismatch: 0 };
  const promptVerification = { verified: 0, missing_worker: 0, missing_digest: 0, digest_mismatch: 0, unverified_enqueue: 0 };
  for (const row of submitted) {
    enqueueVerification[row.enqueueVerification]++;
    promptVerification[row.promptVerification]++;
  }
  return {
    submitted: submitted.length, withWorker: submitted.filter(row => backend.has(row.enqueuedRequestId)).length,
    validPairedRequests: results.length, enqueueVerification, promptVerification,
    providerMs: percentiles(results.map(row => row.providerMs)),
    resultFrameMs: percentiles(results.map(row => row.resultFrameMs)),
    completionTokens: percentiles(results.map(row => row.completionTokens)), finishReasons,
    promptCache: { observed: hit.length, withHit: hit.filter(row => row.promptCacheHitTokens > 0).length },
    json: {
      complete, rate: ratio(complete, submitted.length), timeout: count(submitted, 'timeout'),
      providerTimeout: count(submitted, 'providerTimeout'), clientTimeout: count(submitted, 'clientTimeout'),
      truncated: count(submitted, 'truncated'), invalidJson: count(submitted, 'invalidJson'),
      validationFailed: count(submitted, 'validationFailed'), responseMissing: count(submitted, 'responseMissing'),
    },
    quality: { correct, misidentified, missed, accuracy: ratio(correct, correct + misidentified + missed),
      unreliableImageMismatches: count(results, 'unreliableImageMismatch') },
  };
}

const A = group('A');
const B = group('B');
const denominator = validPairs.length;
const completeA = validPairs.filter(([a]) => a.jsonComplete).length;
const completeB = validPairs.filter(([, b]) => b.jsonComplete).length;
const pairedJson = {
  A: { complete: completeA, denominator, rate: ratio(completeA, denominator) },
  B: { complete: completeB, denominator, rate: ratio(completeB, denominator) },
  deltaComplete: completeB - completeA,
  deltaPercentagePoints: ratio(100 * (completeB - completeA), denominator),
};

function pairedLatency(key) {
  const usable = validPairs.filter(pair => pair.every(row => finite(row[key])));
  const a = percentiles(usable.map(pair => pair[0][key]));
  const b = percentiles(usable.map(pair => pair[1][key]));
  return { A: a, B: b, deltaP50: delta(a.p50, b.p50), deltaP95: delta(a.p95, b.p95) };
}

const regressions = validPairs.flatMap(([a, b]) => {
  const newMisidentified = addedNames(a.misidentified, b.misidentified);
  const newMissed = addedNames(a.missed, b.missed);
  const regressed = b.correct < a.correct || newMisidentified.length || newMissed.length ||
    (b.unreliableImageMismatch && !a.unreliableImageMismatch) || (a.jsonComplete && !b.jsonComplete);
  return regressed ? [{ caseId: a.caseId, A: a, B: b, newMisidentified, newMissed }] : [];
});
console.log(JSON.stringify({
  mode: data.mode, expectedPromptSha256, plannedPairs: cases.length,
  submittedPairs: submittedPairs.length, validPairs: validPairs.length, enqueueMismatches, unmatchedWorkerRequestIds,
  A, B, paired: { providerMs: pairedLatency('providerMs'), resultFrameMs: pairedLatency('resultFrameMs'), json: pairedJson },
  regressions, rows,
}, null, 2));
