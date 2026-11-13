import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RECOGNITION_ITEMS, validateFoodRecognition,
} from '../src/domain/recognition/foodRecognition.ts';
import { parseFoodRecognition } from '../src/infrastructure/deepseek/foodRecognition.ts';
import { PORTION_EXAMPLE_CASES, PORTION_EXAMPLES } from '../src/infrastructure/deepseek/portionExamples.ts';
import { SYSTEM_PROMPT, buildVisionRequestBody } from '../src/infrastructure/deepseek/visionRequest.ts';
import { MAX_COMPLETION_TOKENS } from '../src/infrastructure/deepseek/config.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { TEST_KEY, VALID_RECOGNITION, makeEnv, okCompletion, writeFakePhoto } from './helpers/nodeAdapters.ts';

const base = () => JSON.parse(VALID_RECOGNITION) as { food_items: Record<string, unknown>[]; [key: string]: unknown };

const excluded = () => ({
  display_name: '火锅', visual_evidence: '桌中锅内可见食材', preparation: '煮',
  portion: { group: 'hotpot', region: '桌中锅', scope: 'shared', kind: 'mixed', size: 'large', basis: '' },
  portion_estimable: false, intake_estimable: false, exclusion_reason: '共享锅，个人摄入不明',
});

test('F-06 prompt and validator share the 20-item total limit', () => {
  const body = buildVisionRequestBody({ base64Jpeg: 'QUJDRA==', jsonMode: false });
  const system = (body.messages as { content: unknown }[])[0]!.content as string;
  assert.match(system, new RegExp(`合计最多 ${MAX_RECOGNITION_ITEMS} 项`));
  assert.match(system, /excluded_items/);
  assert.equal((body as { max_tokens: number }).max_tokens, MAX_COMPLETION_TOKENS);

  const items = Array.from({ length: MAX_RECOGNITION_ITEMS }, (_, i) => {
    const food = { ...base().food_items[0]! };
    food.display_name = `菜${i}`;
    food.portion = { ...(food.portion as Record<string, unknown>), group: `g${i}` };
    return food;
  });
  const twentyNine = { ...base(), food_items: items.slice(0, 19), excluded_items: [excluded()] };
  assert.equal(parseFoodRecognition(JSON.stringify(twentyNine)).ok, true);
  const tooMany = { ...base(), food_items: items, excluded_items: [excluded()] };
  assert.equal(parseFoodRecognition(JSON.stringify(tooMany)).ok, false);
  assert.match((parseFoodRecognition(JSON.stringify(tooMany)) as { reason: string }).reason, /总项数过多/);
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

test('F-08 every few-shot example is a complete, parseable response with top-level preparation', () => {
  assert.equal(PORTION_EXAMPLES, PORTION_EXAMPLE_CASES.join('\n'));
  for (const [index, example] of PORTION_EXAMPLE_CASES.entries()) {
    const parsed = parseFoodRecognition(example, { requirePortion: true });
    assert.equal(parsed.ok, true, `example ${index} must parse: ${parsed.ok ? '' : parsed.reason}`);
    if (!parsed.ok) continue;
    for (const food of parsed.value.food_items) {
      assert.equal(typeof food.preparation, 'string');
      assert.ok(food.portion, `example ${index} food must have portion`);
    }
    for (const item of parsed.value.excluded_items ?? []) {
      assert.equal(item.preparation?.includes('preparation') ?? false, false);
    }
    assert.equal('preparation' in (parsed.value.food_items[0]?.portion ?? {}), false);
  }
  assert.match(SYSTEM_PROMPT, /均为完整 JSON 响应/);
  const body = buildVisionRequestBody({ base64Jpeg: 'QUJDRA==', jsonMode: false });
  const system = (body.messages as { content: unknown }[])[0]!.content as string;
  for (const example of PORTION_EXAMPLE_CASES) assert.ok(system.includes(example));
});

async function failedRecognition(responderContent: string, finishReason = 'stop') {
  const env = await makeEnv();
  await env.deps.keys.save(TEST_KEY);
  await env.deps.keys.markVerified(env.clock.t);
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
    await submitPhoto(env.deps, { clientOpId: 'no-portion', sourceUri: photo, captureSource: 'camera', width: 10, height: 10, recognizeWithConsent: true });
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
    await submitPhoto(env.deps, { clientOpId: 'length', sourceUri: photo, captureSource: 'camera', width: 10, height: 10, recognizeWithConsent: true });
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
