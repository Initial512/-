// P2-10 polling A/B bench: drives the real runPendingJobs under a mocked clock.
// BENCH_ROOT=<worktree>/health-ai-app BENCH_LABEL=<name> BENCH_OUT=<file.json>
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';

const root = process.env.BENCH_ROOT!;
const { createVisionGateway } = await import(`${root}/src/application/accounts/visionGateway.ts`);
const { runPendingJobs } = await import(`${root}/src/application/jobRunner.ts`);
const { submitPhoto } = await import(`${root}/src/application/submitPhoto.ts`);
const { makeEnv, VALID_RECOGNITION, writeFakePhoto } = await import(`${root}/__tests__/helpers/nodeAdapters.ts`);

const turn = () => new Promise<void>(resolve => setImmediate(resolve));
const STEP = 250;

async function runOnce(t: TestContext, completeAt: number | null) {
  const env = await makeEnv();
  const gets: number[] = [];
  let posts = 0;
  let base = 0;
  const visionGateway = createVisionGateway(() => 'bench', async (_path: string, _body: unknown, method?: string) => {
    if (method === 'POST') { posts += 1; base = Date.now(); return { state: 'queued' }; }
    const at = Date.now() - base;
    gets.push(at);
    return completeAt !== null && at >= completeAt
      ? { state: 'succeeded', result: { content: VALID_RECOGNITION } } : { state: 'queued' };
  });
  const deps = { ...env.deps, newId: randomUUID, visionGateway };
  try {
    const meal = await submitPhoto(deps, { clientOpId: randomUUID(), sourceUri: await writeFakePhoto(env.srcDir, 'b.jpg'),
      captureSource: 'library', width: 1280, height: 960 });
    let done = false;
    const run = runPendingJobs(deps, { targetJobId: meal.jobId! }).finally(() => { done = true; });
    for (let i = 0; i < 20 && posts === 0; i += 1) await turn();
    for (let elapsed = 0; elapsed <= 61_000 && !done; elapsed += STEP) { t.mock.timers.tick(STEP); await turn(); await turn(); }
    const summary = await run;
    const observedAt = summary.completed ? gets.at(-1)! : null;
    return { completeAt, completed: summary.completed, observedAt, latency: observedAt === null ? null : observedAt - completeAt!,
      gets: gets.length, posts, requests: posts + gets.length, getTimes: gets };
  } finally { env.cleanup(); }
}

test('bench', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const points = [1_000, 5_000, 10_000, 14_000, 15_000, 15_500, 16_000, 17_000, 18_000, 20_000, 21_000, 25_000, 30_000, 40_000, 50_000, 55_000, 58_000, 59_000];
  const named = [];
  for (const p of points) named.push(await runOnce(t, p));
  const timeout = await runOnce(t, null);
  // Uniform completion times across the slow phase, 250 ms grid.
  const sweep = [];
  for (let p = 15_250; p < 59_750; p += 250) sweep.push(await runOnce(t, p));
  const done = sweep.filter(r => r.completed);
  const lat = done.map(r => r.latency!);
  const mean = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
  const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
  const out = {
    label: process.env.BENCH_LABEL, node: process.version, asyncContextDisabled: process.env.QINGSHI_DISABLE_NODE_ASYNC_CONTEXT === '1',
    named: named.map(({ getTimes, ...r }) => r),
    timeout: { ...timeout, getTimes: timeout.getTimes },
    slowSweep: { samples: sweep.length, completed: done.length, latencyMean: mean(lat), latencyP50: pct(lat, 0.5),
      latencyP95: pct(lat, 0.95), latencyMax: Math.max(...lat), getsMean: +(done.reduce((a, r) => a + r.gets, 0) / done.length).toFixed(2) },
  };
  writeFileSync(process.env.BENCH_OUT!, JSON.stringify(out, null, 2));
});
