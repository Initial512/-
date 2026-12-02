import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFoodRecognition } from '../../../health-ai-app/src/infrastructure/deepseek/foodRecognition.ts';
import { unestimatedFoods } from '../../../health-ai-app/src/domain/recognition/foodRecognition.ts';
import { estimateRecognizedMeal } from '../../../health-ai-app/src/domain/recognition/portionValidation.ts';

const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert(['live', 'offline'].includes(data.mode));
const { cases, submissions, worker } = data;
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
  const remaining = [...labels];
  const misidentified = [];
  for (const name of predictions) {
    const i = remaining.findIndex(aliases => aliases.some(alias => normalize(alias) === normalize(name)));
    if (i >= 0) remaining.splice(i, 1);
    else misidentified.push(name);
  }
  return { correct: labels.length - remaining.length, misidentified, missed: remaining.map(aliases => aliases[0]) };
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
const byRequest = indexBy(submissions.filter(row => row.requestId !== null), 'requestId');
indexBy(submissions, 'operationId');
for (const id of backend.keys()) assert(byRequest.has(id), `Unmatched backend request ${id}`);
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
  const event = backend.get(submission.requestId);
  if (event) assert(event.event === 'worker_finished' && event.kind === 'recognition');
  for (const value of [event?.provider_latency_ms, submission.resultFrameMs]) {
    assert(value == null || (finite(value) && value >= 0), 'Invalid timing');
  }
  if (finite(submission.resultFrameMs)) assert(event?.final_state === 'succeeded', 'Unmatched result frame');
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
  if (finite(submission.providerMs) && finite(event?.provider_latency_ms)) {
    assert.equal(submission.providerMs, event.provider_latency_ms, `Provider timing mismatch for ${submission.requestId}`);
  }
  return {
    caseId: photo.id, arm, operationId: submission.operationId, requestId: submission.requestId,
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

function group(arm) {
  const results = rows.filter(row => row.arm === arm);
  const correct = results.reduce((n, row) => n + row.correct, 0);
  const misidentified = results.reduce((n, row) => n + row.misidentified.length, 0);
  const missed = results.reduce((n, row) => n + row.missed.length, 0);
  const finishReasons = Object.create(null);
  for (const row of results) {
    const reason = row.finishReason ?? 'unavailable';
    finishReasons[reason] = (finishReasons[reason] ?? 0) + 1;
  }
  const hit = results.filter(row => finite(row.promptCacheHitTokens));
  const complete = count(results, 'jsonComplete');
  return {
    submitted: results.length, withWorker: count(results, 'workerState'),
    providerMs: percentiles(results.map(row => row.providerMs)),
    resultFrameMs: percentiles(results.map(row => row.resultFrameMs)),
    completionTokens: percentiles(results.map(row => row.completionTokens)), finishReasons,
    promptCache: { observed: hit.length, withHit: hit.filter(row => row.promptCacheHitTokens > 0).length },
    json: {
      complete, rate: ratio(complete, results.length), timeout: count(results, 'timeout'),
      providerTimeout: count(results, 'providerTimeout'), clientTimeout: count(results, 'clientTimeout'),
      truncated: count(results, 'truncated'), invalidJson: count(results, 'invalidJson'),
      validationFailed: count(results, 'validationFailed'), responseMissing: count(results, 'responseMissing'),
    },
    quality: { correct, misidentified, missed, accuracy: ratio(correct, correct + misidentified + missed),
      unreliableImageMismatches: count(results, 'unreliableImageMismatch') },
  };
}

const A = group('A');
const B = group('B');
const pairs = [...Map.groupBy(rows, row => row.caseId).values()]
  .filter(pair => pair.length === 2)
  .map(pair => pair.sort((a, b) => a.arm.localeCompare(b.arm)));

function pairedLatency(key) {
  const usable = pairs.filter(pair => pair.every(row => finite(row[key])));
  const a = percentiles(usable.map(pair => pair[0][key]));
  const b = percentiles(usable.map(pair => pair[1][key]));
  return { A: a, B: b, deltaP50: delta(a.p50, b.p50), deltaP95: delta(a.p95, b.p95) };
}

const regressions = pairs.filter(([a, b]) => b.correct < a.correct ||
  b.misidentified.length > a.misidentified.length || b.missed.length > a.missed.length ||
  (b.unreliableImageMismatch && !a.unreliableImageMismatch) || (a.jsonComplete && !b.jsonComplete))
  .map(([a, b]) => ({ caseId: a.caseId, A: a, B: b }));
console.log(JSON.stringify({
  mode: data.mode, plannedPairs: cases.length, submittedPairs: pairs.length,
  A, B, paired: { providerMs: pairedLatency('providerMs'), resultFrameMs: pairedLatency('resultFrameMs') },
  regressions, rows,
}, null, 2));
