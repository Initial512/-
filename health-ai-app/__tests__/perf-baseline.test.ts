import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { recognizeLatestPhoto as runPendingJobs } from './helpers/explicitRecognition.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { listActiveMeals } from '../src/infrastructure/persistence/mealRepository.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

/**
 * 代码级基准（Node SQLite，400 餐）：这两条是随数据量线性恶化的路径。
 * 本机实测（全部识别完成的 400 餐）中位数约 1 ms / 3–4 ms；阈值放得很宽，只拦数量级的回退（如丢索引、N+1），不追求精确计时；
 * 取多次中位数，避免机器抖动导致误报。真机还要再乘桥接开销，阈值不代表 Android 实际耗时。
 */
const MEALS = 400;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
async function timed(fn: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await fn();
  return performance.now() - start;
}

test(`基准：${MEALS} 餐下 listActiveMeals(50) < 50ms，删除 10 餐 < 200ms`, async () => {
  const env = await makeEnv();
  try {
    env.enableAi();
    const photo = await writeFakePhoto(env.srcDir, 'perf.jpg');
    const ids: string[] = [];
    const jobs: string[] = [];
    for (let i = 0; i < MEALS; i++) {
      const stored = await submitPhoto(env.deps, { clientOpId: `perf-${i}`, sourceUri: photo, captureSource: 'camera', width: 10, height: 10 });
      ids.push(stored.mealId);
      jobs.push(stored.jobId!);
      env.clock.t += 60_000;
    }
    // 真实跑完识别：带 result_json 与食物行，才是 listActiveMeals 的重路径（activeResultJson / snapshotFoodsJson）。
    for (const targetJobId of jobs) assert.equal((await runPendingJobs(env.deps, { targetJobId })).completed, 1);
    const list: number[] = [];
    for (let i = 0; i < 7; i++) list.push(await timed(() => listActiveMeals(env.deps.db, 50)));
    assert.equal((await listActiveMeals(env.deps.db, 50)).length, 50);
    const remove: number[] = [];
    for (let round = 0; round < 3; round++) {
      const batch = ids.splice(0, 10);
      remove.push(await timed(async () => { for (const id of batch) await deleteMeal(env.deps, id); }));
    }
    assert.ok(median(list) < 50, `listActiveMeals(50) 中位数 ${median(list).toFixed(1)}ms ≥ 50ms`);
    assert.ok(median(remove) < 200, `删除 10 餐中位数 ${median(remove).toFixed(1)}ms ≥ 200ms`);
  } finally { env.cleanup(); }
});
