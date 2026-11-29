import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFoodRecognition } from '../src/domain/recognition/foodRecognition.ts';
import { parseFoodRecognition } from '../src/infrastructure/deepseek/foodRecognition.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { recognizeLatestPhoto as runPendingJobs } from './helpers/explicitRecognition.ts';
import { VALID_RECOGNITION, makeEnv, okCompletion, writeFakePhoto } from './helpers/nodeAdapters.ts';

const base = () => JSON.parse(VALID_RECOGNITION) as { food_items: Record<string, unknown>[]; [key: string]: unknown };

const excluded = () => ({
  display_name: '火锅', visual_evidence: '桌中锅内可见食材', preparation: '煮',
  portion: { group: 'hotpot', region: '桌中锅', scope: 'shared', kind: 'mixed', size: 'large', basis: '' },
  portion_estimable: false, intake_estimable: false, exclusion_reason: '共享锅，个人摄入不明',
});

test('F-07 fresh responses require portion; historical stored responses remain readable', () => {
  const missing = base();
  delete missing.food_items[0]!.portion;
  assert.equal(parseFoodRecognition(JSON.stringify(missing)).ok, true, '历史只读必须保持兼容');
  const strict = validateFoodRecognition(missing, { requirePortion: true });
  assert.equal(strict.ok, false);
  assert.match((strict as { reason: string }).reason, /portion/);
  assert.equal(validateFoodRecognition({ ...base(), food_items: [{ ...base().food_items[0]!, portion: null }] }, { requirePortion: true }).ok, false);
  assert.equal(validateFoodRecognition({ ...base(), food_items: [{ ...base().food_items[0]!, portion: 'bad' }] }, { requirePortion: true }).ok, false);
  assert.equal(validateFoodRecognition({ ...base(), food_items: [{ ...base().food_items[0]!, portion: { ...(base().food_items[0]!.portion as Record<string, unknown>), kind: 'wrong' } }] }, { requirePortion: true }).ok, false);
});

async function failedRecognition(responderContent: string, finishReason = 'stop') {
  const env = await makeEnv();
  env.enableAi();
  env.setResponder(async () => {
    const body = JSON.parse(okCompletion(responderContent).body) as { choices: { finish_reason: string }[] };
    body.choices[0]!.finish_reason = finishReason;
    return { status: 200, body: JSON.stringify(body) };
  });
  const photo = await writeFakePhoto(env.srcDir, 'contract.jpg');
  return { env, photo };
}

test('F-07 fresh response without portion is rejected and never becomes nutrition', async () => {
  const missing = base();
  delete missing.food_items[0]!.portion;
  const { env, photo } = await failedRecognition(JSON.stringify(missing));
  try {
    await submitPhoto(env.deps, { clientOpId: 'no-portion', sourceUri: photo, captureSource: 'camera', width: 10, height: 10 });
    const summary = await runPendingJobs(env.deps);
    assert.equal(summary.processed, 1);
    assert.equal(env.calls.length, 1);
    const job = await env.deps.db.getFirstAsync<{ state: string; result_json: string | null }>('SELECT state,result_json FROM ai_jobs');
    assert.notEqual(job?.state, 'completed');
    assert.equal(job?.result_json, null);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM food_items WHERE status='active'"))?.n, 0);
  } finally { env.cleanup(); }
});

test('F-10 finish_reason=length is a clear failure and never uses partial JSON', async () => {
  const { env, photo } = await failedRecognition(VALID_RECOGNITION, 'length');
  try {
    await submitPhoto(env.deps, { clientOpId: 'length', sourceUri: photo, captureSource: 'camera', width: 10, height: 10 });
    const summary = await runPendingJobs(env.deps);
    assert.equal(summary.processed, 1);
    assert.equal(env.calls.length, 1, '截断响应不得自动重试导致重复计费');
    const job = await env.deps.db.getFirstAsync<{ state: string; result_json: string | null; last_error_message: string | null }>('SELECT state,result_json,last_error_message FROM ai_jobs');
    assert.notEqual(job?.state, 'completed');
    assert.equal(job?.result_json, null);
    assert.match(job?.last_error_message ?? '', /长度上限|截断/);
    assert.equal((await env.deps.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM food_items WHERE status='active'"))?.n, 0);
  } finally { env.cleanup(); }
});

test('排除项校验失败时，错误路径指向 excluded_items 而不是 food_items', () => {
  const bad = { ...excluded(), display_name: 42 };
  const result = validateFoodRecognition({ ...base(), excluded_items: [excluded(), bad] });
  assert.equal(result.ok, false);
  assert.match((result as { reason: string }).reason, /^\$\.excluded_items\[1\]\.display_name/);
});


test('descriptions are truncated and note lists discard blanks and keep ten entries', () => {
  const raw = base();
  const long = '描'.repeat(201);
  raw.food_items[0]!.visual_evidence = long;
  raw.food_items[0]!.preparation = long;
  (raw.food_items[0]!.portion as Record<string, unknown>).basis = long;
  raw.food_items[0]!.possible_hidden_ingredients = ['', '  ', ...Array(12).fill(long)];
  raw.uncertainty_notes = ['', ...Array(12).fill(long)];
  raw.excluded_items = [{ ...excluded(), visual_evidence: long, preparation: long, exclusion_reason: long }];
  const parsed = validateFoodRecognition(raw, { requirePortion: true });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const food = parsed.value.food_items[0]!;
  assert.equal(food.visual_evidence, '描'.repeat(200));
  assert.equal(food.preparation.length, 200);
  assert.equal(food.portion!.basis.length, 200);
  assert.deepEqual(food.possible_hidden_ingredients, Array(10).fill('描'.repeat(200)));
  assert.deepEqual(parsed.value.uncertainty_notes, Array(10).fill('描'.repeat(200)));
  assert.equal(parsed.value.excluded_items![0]!.exclusion_reason!.length, 200);
  assert.equal(parsed.value.excluded_items![0]!.visual_evidence!.length, 200);
  assert.equal(parsed.value.excluded_items![0]!.preparation!.length, 200);
});

test('names, portion identifiers, and malformed description types remain strict', () => {
  for (const field of ['display_name', 'visual_evidence', 'preparation']) {
    const raw = base(); raw.food_items[0]![field] = field === 'display_name' ? '字'.repeat(201) : 42;
    assert.equal(validateFoodRecognition(raw).ok, false, field);
  }
  for (const field of ['group', 'region']) {
    const raw = base(); (raw.food_items[0]!.portion as Record<string, unknown>)[field] = '字'.repeat(201);
    assert.equal(validateFoodRecognition(raw).ok, false, field);
  }
});
