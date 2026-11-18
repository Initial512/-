// Offline golden comparison against the unchanged client request builders.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildVisionRequestBody } from '../../health-ai-app/src/infrastructure/deepseek/visionRequest.ts';
import { buildRecipeRequestBody } from '../../health-ai-app/src/infrastructure/deepseek/recipeRequest.ts';
const cases = [
  ['recognition', { image: {base64: 'YWJj'}, user_description: null }],
  ['recognition', { image: {base64: 'YWJj'}, user_description: '  一碗米饭  ' }],
  ['recognition', { image: {base64: 'YWJj'}, user_description: '\uFEFF 一碗米饭 \uFEFF' }],
  ['recipe', {question: '晚饭吃什么', history: []}],
  ['recipe', {question: '想喝酒', history: [{question: '你好', answer: {reply: '可以聊聊晚饭', picks: [{id: 'synthetic', reason: '合适'}]}}]}],
];
const backendDir = new URL('../', import.meta.url);
const result = spawnSync(fileURLToPath(new URL('../.venv/bin/python', import.meta.url)), ['-c',
  'import json,sys;from app.gateway_provider import build_request;print(json.dumps([build_request(k,v) for k,v in json.load(sys.stdin)],ensure_ascii=False))'],
  {cwd: backendDir, input: JSON.stringify(cases), encoding:'utf8'});
assert.equal(result.status, 0, 'offline Python builders must execute');
const actual = JSON.parse(result.stdout);
cases.forEach(([kind,payload], i) => {
  const expected = kind === 'recognition'
    ? buildVisionRequestBody({base64Jpeg:payload.image.base64,userDescription:payload.user_description,jsonMode:false})
    : buildRecipeRequestBody(payload.history,payload.question);
  expected.model='mock-offline-v1'; // The ONLY intentional difference in this stage.
  assert.deepEqual(actual[i], expected, `client builder parity case ${i}`);
});
console.log(`${cases.length} request builder parity assertions passed (model fixed to mock)`);
