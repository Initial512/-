/** Records data lifecycle: real SQLite repositories plus deterministic async races. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { deleteMeal } from '../src/application/keyAndMaintenance.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { aggregateDashboard, type DashboardData } from '../src/domain/dashboard/dashboard.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { listRecordDates } from '../src/infrastructure/persistence/mealRepository.ts';
import { RecordsDataController } from '../src/features/records/recordsDataController.ts';
import type { RecordsDataSource } from '../src/application/recordsData.ts';
import { addDays } from '../src/domain/time/display.ts';
import { makeEnv, TEST_KEY, writeFakePhoto } from './helpers/nodeAdapters.ts';

const enabledContext = (date: string, today = date) => ({ enabled: true, date, today });

function makeController(env: Awaited<ReturnType<typeof makeEnv>>, overrides: Partial<RecordsDataSource> = {}) {
  const calls = { dashboard: [] as string[], dates: [] as string[] };
  const controller = new RecordsDataController({
    loadDashboard: (date) => {
      calls.dashboard.push(date);
      return overrides.loadDashboard?.(date)
        ?? loadDashboard(env.deps.db, env.deps.now(), env.deps.tzOffsetMin(), date);
    },
    listRecordDates: (today) => {
      calls.dates.push(today);
      return overrides.listRecordDates?.(today)
        ?? listRecordDates(env.deps.db, addDays(today, -400), today);
    },
  });
  return { controller, calls };
}

async function saveMeal(env: Awaited<ReturnType<typeof makeEnv>>, clientOpId: string) {
  const uri = await writeFakePhoto(env.srcDir, `${clientOpId}.jpg`);
  return submitPhoto(env.deps, {
    clientOpId, sourceUri: uri, captureSource: 'library', width: 320, height: 240, capturedAtUtc: null,
  });
}

describe('记录页数据生命周期', () => {
  test('首次进入各读取一次；重复渲染不重读，选日期只重读餐食', async () => {
    const env = await makeEnv();
    try {
      const { controller, calls } = makeController(env);
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      await controller.setContext(enabledContext(today));
      assert.equal(controller.getSnapshot().data?.statisticsDate, today);
      assert.deepEqual(calls, { dashboard: [today], dates: [today] });

      for (let i = 0; i < 25; i += 1) await controller.setContext(enabledContext(today));
      assert.deepEqual(calls, { dashboard: [today], dates: [today] }, 'unrelated App snapshot rerenders have no records invalidation input');

      await controller.setContext(enabledContext('2026-10-25', today));
      assert.equal(controller.getSnapshot().data?.statisticsDate, '2026-10-25');
      assert.deepEqual(calls, { dashboard: [today, '2026-10-25'], dates: [today] });
    } finally { env.cleanup(); }
  });

  test('快速连续切换日期时，旧查询完成不能覆盖新日期', async () => {
    const env = await makeEnv();
    try {
      const pending = new Map<string, (data: DashboardData) => void>();
      const { controller, calls } = makeController(env, {
        loadDashboard: (date) => new Promise((resolve) => pending.set(date, resolve)),
      });
      const first = controller.setContext(enabledContext('2026-10-24', '2026-10-26'));
      await Promise.resolve();
      const second = controller.setContext(enabledContext('2026-10-25', '2026-10-26'));
      await Promise.resolve();

      pending.get('2026-10-25')!(aggregateDashboard('2026-10-25', [], null));
      await second;
      pending.get('2026-10-24')!(aggregateDashboard('2026-10-24', [], null));
      await first;

      assert.equal(controller.getSnapshot().date, '2026-10-25');
      assert.equal(controller.getSnapshot().data?.statisticsDate, '2026-10-25');
      assert.deepEqual(calls.dashboard, ['2026-10-24', '2026-10-25']);
      assert.deepEqual(calls.dates, ['2026-10-26']);
    } finally { env.cleanup(); }
  });

  test('同日在途通知复用同一读取并合批补跑', async () => {
    const env = await makeEnv();
    try {
      const pending: ((data: DashboardData) => void)[] = [];
      let reads = 0;
      const { controller } = makeController(env, {
        loadDashboard: () => {
          reads += 1;
          return new Promise((resolve) => pending.push(resolve));
        },
      });
      const entered = controller.setContext(enabledContext('2026-10-26'));
      await Promise.resolve();
      const joined = controller.queueChanged();
      const duplicate = controller.queueChanged();
      assert.equal(joined, duplicate);
      assert.equal(reads, 1);

      pending[0]!(aggregateDashboard('2026-10-26', [], null));
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(reads, 2);
      pending[1]!(aggregateDashboard('2026-10-26', [], null));
      await Promise.all([entered, joined, duplicate]);
      assert.equal(reads, 2);
    } finally { env.cleanup(); }
  });

  test('新增餐食后同时刷新餐食与日期标记；删除后两者都移除该记录', async () => {
    const env = await makeEnv();
    try {
      const { controller } = makeController(env);
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      await controller.setContext(enabledContext(today));
      const saved = await saveMeal(env, 'lifecycle-add');
      await controller.mealChanged();
      assert.equal(controller.getSnapshot().data?.meals.length, 1);
      assert.ok(controller.getSnapshot().dates.includes(today));

      await deleteMeal(env.deps, saved.mealId);
      await controller.mealChanged();
      assert.equal(controller.getSnapshot().data?.meals.length, 0);
      assert.ok(!controller.getSnapshot().dates.includes(today));
    } finally { env.cleanup(); }
  });

  test('AI 识别领取与结果落库会刷新记录状态；空闲队列不触发读取', async () => {
    const env = await makeEnv();
    try {
      const { controller, calls } = makeController(env);
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      await controller.setContext(enabledContext(today));
      await env.deps.keys.save(TEST_KEY);
      await env.deps.keys.markVerified(env.clock.t);
      const saved = await submitPhoto(env.deps, {
        clientOpId: 'lifecycle-ai', sourceUri: await writeFakePhoto(env.srcDir, 'lifecycle-ai.jpg'),
        captureSource: 'camera', width: 640, height: 480, capturedAtUtc: null, recognizeWithConsent: true,
      });
      const refreshes: Promise<void>[] = [];
      const result = await runPendingJobs(env.deps, {
        onRecordsChanged: () => { refreshes.push(controller.queueChanged()); },
      });
      await Promise.all(refreshes);
      assert.equal(result.completed, 1);
      assert.equal(refreshes.length, 2, 'queue claim and committed outcome each signal a real row change');
      const recognized = controller.getSnapshot().data?.meals.find((meal) => meal.id === saved.mealId);
      assert.equal(recognized?.jobState, 'completed');
      assert.equal(recognized?.recognition?.quality, 'reliable');
      assert.equal(calls.dates.length, 1, 'AI state changes do not alter date markers');

      const dashboardCalls = calls.dashboard.length;
      let notifications = 0;
      await runPendingJobs(env.deps, { onRecordsChanged: () => { notifications += 1; } });
      assert.equal(notifications, 0, 'empty queue has no SQLite row mutation');
      assert.equal(calls.dashboard.length, dashboardCalls, 'empty queue does not reread records');
    } finally { env.cleanup(); }
  });

  test('离开记录页后再次进入会读取最新本地数据', async () => {
    const env = await makeEnv();
    try {
      const { controller, calls } = makeController(env);
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      await controller.setContext(enabledContext(today));
      await controller.setContext({ enabled: false, date: null, today });
      await saveMeal(env, 'lifecycle-reenter');
      await controller.setContext(enabledContext(today));
      assert.equal(controller.getSnapshot().data?.meals.length, 1);
      assert.equal(calls.dashboard.length, 2);
      assert.equal(calls.dates.length, 2);
    } finally { env.cleanup(); }
  });

  test('离开记录页会使未完成读取失效，重进后再读取数据库', async () => {
    const env = await makeEnv();
    try {
      let resolveFirst!: (data: DashboardData) => void;
      let readCount = 0;
      const { controller } = makeController(env, {
        loadDashboard: (date) => {
          readCount += 1;
          if (readCount === 1) return new Promise((resolve) => { resolveFirst = resolve; });
          return loadDashboard(env.deps.db, env.deps.now(), env.deps.tzOffsetMin(), date);
        },
      });
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      const entered = controller.setContext(enabledContext(today));
      await Promise.resolve();
      await controller.setContext({ enabled: false, date: null, today });
      const leftSnapshot = controller.getSnapshot();
      resolveFirst(aggregateDashboard(today, [], null));
      await entered;
      assert.equal(controller.getSnapshot(), leftSnapshot, 'leaving the page invalidates the pending result');

      await saveMeal(env, 'lifecycle-leave-reenter');
      await controller.setContext(enabledContext(today));
      assert.equal(controller.getSnapshot().data?.meals.length, 1);
      assert.equal(readCount, 2);
    } finally { env.cleanup(); }
  });

  test('前台恢复刷新本地记录与日期标记', async () => {
    const env = await makeEnv();
    try {
      const { controller, calls } = makeController(env);
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      await controller.setContext(enabledContext(today));
      await saveMeal(env, 'lifecycle-resume');
      await controller.refreshAll(); // AppState 'active' uses this same operation.
      assert.equal(controller.getSnapshot().data?.meals.length, 1);
      assert.deepEqual(calls, { dashboard: [today, today], dates: [today, today] });
    } finally { env.cleanup(); }
  });

  test('04:00 统计日变化刷新当前餐食和日期范围', async () => {
    const env = await makeEnv();
    try {
      const { controller, calls } = makeController(env);
      env.clock.t = Date.UTC(2026, 9, 26, 19, 59);
      const before = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      await controller.setContext(enabledContext(before));
      env.clock.t += 60_000;
      const after = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      assert.equal(before, '2026-10-26');
      assert.equal(after, '2026-10-27');
      await controller.setContext(enabledContext(after));
      assert.equal(controller.getSnapshot().data?.statisticsDate, after);
      assert.deepEqual(calls.dashboard, [before, after]);
      assert.deepEqual(calls.dates, [before, after]);
    } finally { env.cleanup(); }
  });

  test('读取失败显示明确错误，手动重试成功后恢复数据', async () => {
    const env = await makeEnv();
    try {
      let fail = true;
      const { controller } = makeController(env, {
        loadDashboard: async (date) => {
          if (fail) throw new Error('synthetic local read failure');
          return loadDashboard(env.deps.db, env.deps.now(), env.deps.tzOffsetMin(), date);
        },
      });
      const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
      await controller.setContext(enabledContext(today));
      assert.equal(controller.getSnapshot().error, true);
      assert.equal(controller.getSnapshot().loading, false);
      fail = false;
      await controller.refreshAll();
      assert.equal(controller.getSnapshot().error, false);
      assert.equal(controller.getSnapshot().data?.statisticsDate, today);
    } finally { env.cleanup(); }
  });

  test('查询期间卸载后，异步结果不会发布到已离开的页面', async () => {
    const env = await makeEnv();
    try {
      let resolveRead!: (data: DashboardData) => void;
      const { controller } = makeController(env, {
        loadDashboard: () => new Promise((resolve) => { resolveRead = resolve; }),
      });
      const entered = controller.setContext(enabledContext('2026-10-26'));
      await Promise.resolve();
      controller.dispose();
      const disposedSnapshot = controller.getSnapshot();
      resolveRead(aggregateDashboard('2026-10-26', [], null));
      await entered;
      assert.equal(controller.getSnapshot(), disposedSnapshot);
      assert.equal(controller.getSnapshot().data, null);
    } finally { env.cleanup(); }
  });
});
