import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const [checkout, jpegPath] = process.argv.slice(2);
const load = path => import(pathToFileURL(resolve(checkout, path)).href);
const { createAccountHttp } = await load('src/application/accounts/api.ts');
const { createVisionGateway } = await load('src/application/accounts/visionGateway.ts');
const { createMealEditing } = await load('src/application/mealEditing.ts');
const { recognizeLatestPhoto } = await load('__tests__/helpers/explicitRecognition.ts');
const { makeEnv, VALID_RECOGNITION } = await load('__tests__/helpers/nodeAdapters.ts');
const { recognitionFromRow } = await load('src/application/recognitionResult.ts');
const { submitPhoto } = await load('src/application/submitPhoto.ts');
const { loadDashboard } = await load('src/infrastructure/persistence/dashboardRepository.ts');

const emit = entry => process.stdout.write(JSON.stringify(entry) + '\n');
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
const responses = input[Symbol.asyncIterator]();
// The test process relays the actual client request to its ASGI test client.
const transport = createAccountHttp('https://fixture.invalid', async (url, init) => {
  const headers = new Headers(init.headers);
  emit({ event: 'http', path: new URL(url).pathname, method: init.method, body: init.body ?? null,
    operation: headers.get('idempotency-key'), capability: headers.get('x-qingshi-recognition-format') });
  const message = await responses.next();
  assert.equal(message.done, false);
  const response = JSON.parse(message.value);
  return new Response(JSON.stringify(response.payload), { status: response.status });
});

const env = await makeEnv();
try {
  const bytes = await readFile(jpegPath);
  const sourceUri = join(env.srcDir, 'recognition.jpg');
  await copyFile(jpegPath, sourceUri);
  env.deps.newId = randomUUID;
  env.deps.prepareImage = async () => ({ base64: bytes.toString('base64'),
    sha256: createHash('sha256').update(bytes).digest('hex'), width: 320, height: 240 });
  env.deps.visionGateway = createVisionGateway(() => 'isolated-account',
    (path, body, method, signal) => transport.request(path, body, 'synthetic-session', method, signal));
  emit({ event: 'ready', legacyContent: VALID_RECOGNITION });
  const { mealId } = await submitPhoto(env.deps, { clientOpId: randomUUID(), sourceUri,
    captureSource: 'library', width: 320, height: 240 });
  const editing = createMealEditing(env.deps);
  await editing.updateType({ mealId, slot: '午餐' });
  const run = await recognizeLatestPhoto(env.deps);
  const { meal, record } = await editing.readRecordView(mealId);
  const dashboard = await loadDashboard(env.deps.db, env.clock.t, env.deps.tzOffsetMin());
  emit({ event: 'complete', completed: run.completed, meal: meal?.names, kcal: meal?.nutrition?.kcal,
    dayKcal: dashboard.total?.kcal, items: (await env.deps.db.getFirstAsync(
      "SELECT count(*) AS n FROM food_items WHERE status='active'")).n,
    centralMeal: recognitionFromRow(record)?.central_meal ?? null });
} finally {
  input.close();
  env.cleanup();
}
