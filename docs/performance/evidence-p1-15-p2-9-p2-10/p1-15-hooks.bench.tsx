import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { makeEnv, writeFakePhoto, type TestEnv } from '../../../health-ai-app/__tests__/helpers/nodeAdapters.ts';
import { saveHealthProfile } from '../../../health-ai-app/src/infrastructure/persistence/healthRepository.ts';
import { submitPhoto } from '../../../health-ai-app/src/application/submitPhoto.ts';
import { completeJob } from '../../../health-ai-app/src/infrastructure/persistence/mealRepository.ts';
import { createAppDeps } from '../../../health-ai-app/src/bootstrap/composition.ts';
import { runPendingJobs, type RunOptions, type RunSummary } from '../../../health-ai-app/src/application/jobRunner.ts';
import { benchTracking, resetBenchMetrics, type ConsumerMetrics } from './benchInstrumentation.tsx';
import { collectProvenance } from './provenance.ts';

let mockNetworkListener: ((state: { isConnected: boolean; isInternetReachable: boolean | null }) => void) | null = null;

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
}));
jest.mock('react-native/Libraries/AppState/AppState', () => ({
  __esModule: true,
  default: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn((listener: typeof mockNetworkListener) => {
    mockNetworkListener = listener;
    return { remove: jest.fn() };
  }),
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
}));
jest.mock('../../../health-ai-app/src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
jest.mock('../../../health-ai-app/src/application/jobRunner.ts', () => ({
  isQueueRunActive: () => false,
  abortAllJobs: jest.fn(),
  runPendingJobs: jest.fn(),
}));
jest.mock('../../../health-ai-app/src/application/homeSnapshot.ts', () => {
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/application/homeSnapshot.ts')>(
    '../../../health-ai-app/src/application/homeSnapshot.ts',
  );
  return { ...actual, loadLocalSnapshot: jest.fn(actual.loadLocalSnapshot) };
});
jest.mock('../../../health-ai-app/src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);

jest.mock('../../../health-ai-app/src/app/screens/AppRouter.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/app/screens/AppRouter.tsx')>(
    '../../../health-ai-app/src/app/screens/AppRouter.tsx',
  );
  return { ...actual, AppRouter: wrapBenchComponent('AppRouter', actual.AppRouter, true) };
});
jest.mock('../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx')>(
    '../../../health-ai-app/src/features/dashboard/MoonlightHome.tsx',
  );
  return { ...actual, MoonlightHome: wrapBenchComponent('MoonlightHome', actual.MoonlightHome, true) };
});
jest.mock('../../../health-ai-app/src/features/records/RecordsScreen.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/features/records/RecordsScreen.tsx')>(
    '../../../health-ai-app/src/features/records/RecordsScreen.tsx',
  );
  return { ...actual, RecordsScreen: wrapBenchComponent('RecordsScreen', actual.RecordsScreen, true) };
});
jest.mock('../../../health-ai-app/src/features/recipes/RecipeStack.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/features/recipes/RecipeStack.tsx')>(
    '../../../health-ai-app/src/features/recipes/RecipeStack.tsx',
  );
  return { ...actual, RecipeStack: wrapBenchComponent('RecipeStack', actual.RecipeStack, true) };
});
jest.mock('../../../health-ai-app/src/app/screens/MealRoute.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/app/screens/MealRoute.tsx')>(
    '../../../health-ai-app/src/app/screens/MealRoute.tsx',
  );
  return { ...actual, MealRoute: wrapBenchComponent('MealRoute', actual.MealRoute, true) };
});
jest.mock('../../../health-ai-app/src/app/overlays/HomeCalendar.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/app/overlays/HomeCalendar.tsx')>(
    '../../../health-ai-app/src/app/overlays/HomeCalendar.tsx',
  );
  return { ...actual, HomeCalendar: wrapBenchComponent('HomeCalendar', actual.HomeCalendar) };
});
jest.mock('../../../health-ai-app/src/app/overlays/AlbumBackfill.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/app/overlays/AlbumBackfill.tsx')>(
    '../../../health-ai-app/src/app/overlays/AlbumBackfill.tsx',
  );
  return { ...actual, AlbumBackfill: wrapBenchComponent('AlbumBackfill', actual.AlbumBackfill) };
});
jest.mock('../../../health-ai-app/src/app/overlays/CameraOverlay.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/app/overlays/CameraOverlay.tsx')>(
    '../../../health-ai-app/src/app/overlays/CameraOverlay.tsx',
  );
  return { ...actual, CameraOverlay: wrapBenchComponent('CameraOverlay', actual.CameraOverlay) };
});
jest.mock('../../../health-ai-app/src/app/overlays/RootTabs.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/app/overlays/RootTabs.tsx')>(
    '../../../health-ai-app/src/app/overlays/RootTabs.tsx',
  );
  return { ...actual, RootTabs: wrapBenchComponent('RootTabs', actual.RootTabs) };
});
jest.mock('../../../health-ai-app/src/features/records/DatePickerSheet.tsx', () => {
  const { wrapBenchComponent } = require('./benchInstrumentation.tsx');
  const actual = jest.requireActual<typeof import('../../../health-ai-app/src/features/records/DatePickerSheet.tsx')>(
    '../../../health-ai-app/src/features/records/DatePickerSheet.tsx',
  );
  return { ...actual, DatePickerSheet: wrapBenchComponent('DatePickerSheet', actual.DatePickerSheet) };
});

import App from '../../../health-ai-app/App.tsx';

const summary: RunSummary = { stopReason: 'done', processed: 1, completed: 1, failed: 0, discarded: 0 };

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx]!.toFixed(3));
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(3));
}

let env: TestEnv;
let seededMealId = '';

async function seedDataset(e: TestEnv) {
  await saveHealthProfile(e.deps.db, {
    age: 31,
    heightCm: 170,
    weightKg: 70,
    sex: 'male',
    activity: 'moderate',
    goal: 'maintain',
    healthScope: 'general',
  }, null, e.clock.t);
  const src = await writeFakePhoto(e.srcDir, 'seed.jpg');
  for (let dayOffset = 0; dayOffset < 15; dayOffset += 1) {
    const capturedAtUtc = e.clock.t - dayOffset * 86_400_000;
    const res = await submitPhoto(e.deps, {
      clientOpId: `seed-day-${dayOffset}`,
      sourceUri: src,
      captureSource: 'camera',
      width: 1200,
      height: 900,
      capturedAtUtc,
      captureTzOffsetMin: 480,
    });
    if (dayOffset === 0) seededMealId = res.mealId;
    await e.deps.db.runAsync(`UPDATE ai_jobs SET state='processing', locked_at=? WHERE id=?`, [capturedAtUtc + 1000, res.jobId]);
    await completeJob(e.deps.db, {
      jobId: res.jobId,
      now: capturedAtUtc + 2000,
      httpStatus: 200,
      model: 'deepseek-flash',
      finishReason: 'stop',
      promptTokens: 500,
      completionTokens: 120,
      totalTokens: 620,
      latencyMs: 900,
      resultJson: JSON.stringify({
        food_items: [{
          display_name: `测试餐食-${dayOffset}`,
          visual_evidence: '盘中食物',
          estimated_portion_g: 220,
          portion_lower_g: 180,
          portion_upper_g: 260,
          preparation: '清炒',
          possible_hidden_ingredients: [],
          needs_user_confirmation: false,
          kcal: 380 + dayOffset * 5,
          protein_g: 22,
          fat_g: 12,
          carbs_g: 45,
          portion: { group: 'a', region: '主盘', scope: 'meal', kind: 'staple', size: 'medium', basis: '按餐盘估算' },
        }],
        shared_plate_or_portion_ambiguous: false,
        unreliable_image: false,
        uncertainty_notes: [],
      }),
    });
  }
}

beforeEach(async () => {
  jest.useRealTimers();
  mockNetworkListener = null;
  benchTracking.active = false;
  resetBenchMetrics();
  env = await makeEnv();
  await seedDataset(env);
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
  jest.mocked(runPendingJobs).mockImplementation(async () => summary);
});

afterEach(() => {
  benchTracking.active = false;
  env.cleanup();
});

async function measureScenario(
  rounds: number,
  action: (round: number) => Promise<void>,
) {
  const perRound: Array<{
    consumers: Record<string, ConsumerMetrics>;
    refChanges: typeof benchTracking.refChanges;
  }> = [];

  for (let r = 0; r < rounds + 1; r += 1) {
    resetBenchMetrics();
    // Seed lastRefs with current AppRouter props so the first transition inside the round counts accurately
    const curRouter = benchTracking.latestProps.AppRouter as {
      session?: { data?: unknown; home?: unknown };
      queue?: unknown;
      photo?: { state?: unknown; actions?: unknown };
    } | undefined;
    if (curRouter) {
      benchTracking.lastRefs = {
        session: curRouter.session,
        sessionData: curRouter.session?.data,
        sessionHome: curRouter.session?.home,
        queue: curRouter.queue,
        photo: curRouter.photo,
        photoState: curRouter.photo?.state,
        photoActions: curRouter.photo?.actions,
      };
    }
    benchTracking.active = true;
    await action(r);
    benchTracking.active = false;
    if (r === 0) continue; // warmup
    const consumers: Record<string, ConsumerMetrics> = {};
    for (const [k, v] of benchTracking.consumers.entries()) {
      consumers[k] = {
        renders: v.renders,
        commits: v.commits,
        actualDurationMs: Number(v.actualDurationMs.toFixed(3)),
        baseDurationMs: Number(v.baseDurationMs.toFixed(3)),
      };
    }
    perRound.push({ consumers, refChanges: { ...benchTracking.refChanges } });
  }

  const names = new Set<string>();
  for (const r of perRound) for (const k of Object.keys(r.consumers)) names.add(k);
  const aggregatedConsumers: Record<string, {
    rendersPerRound: number;
    commitsPerRound: number;
    actualMsMean: number;
    actualMsP50: number;
    actualMsP95: number;
    baseMsMean: number;
  }> = {};
  for (const name of [...names].sort()) {
    const renders = perRound.map(r => r.consumers[name]?.renders ?? 0);
    const commits = perRound.map(r => r.consumers[name]?.commits ?? 0);
    const actuals = perRound.map(r => r.consumers[name]?.actualDurationMs ?? 0);
    const bases = perRound.map(r => r.consumers[name]?.baseDurationMs ?? 0);
    aggregatedConsumers[name] = {
      rendersPerRound: mean(renders),
      commitsPerRound: mean(commits),
      actualMsMean: mean(actuals),
      actualMsP50: percentile(actuals, 50),
      actualMsP95: percentile(actuals, 95),
      baseMsMean: mean(bases),
    };
  }
  const refKeys = Object.keys(benchTracking.refChanges) as Array<keyof typeof benchTracking.refChanges>;
  const refChangesPerRound = Object.fromEntries(
    refKeys.map(k => [k, mean(perRound.map(r => r.refChanges[k]))]),
  );
  return { rounds, refChangesPerRound, consumers: aggregatedConsumers };
}

test('P1-15 top-level hooks render & commit benchmark', async () => {
  const ROUNDS = Number(process.env.BENCH_ROUNDS ?? '10');
  const label = process.env.BENCH_LABEL ?? 'ad-hoc';
  const outPath = process.env.BENCH_OUT ?? join(tmpdir(), `p1-15-${label}-${Date.now()}.json`);

  const view = await render(<App />);
  await waitFor(() => expect(benchTracking.latestProps.MoonlightHome).toBeDefined(), { timeout: 5000 });
  await waitFor(() => expect((benchTracking.latestProps.MoonlightHome?.state as { kind?: string })?.kind).toBe('ready'), { timeout: 5000 });
  await waitFor(() => expect(jest.mocked(runPendingJobs)).toHaveBeenCalled(), { timeout: 5000 });

  const routerProps = () => benchTracking.latestProps.AppRouter as {
    session: { refresh: (d: typeof env.deps, includePicker?: boolean, includeKey?: boolean) => Promise<void>; home: { setCalendar: (v: boolean) => void } };
    queue: { runQueue: (d: typeof env.deps, trigger: string, jobId?: string) => Promise<void> };
    recipes: { openPanel: () => void; setDraft: (v: string) => void; collapsePanel: () => void };
    nav: { push: (route: unknown) => void; pop: () => void };
  };

  // Scenario A1: Home refresh with unchanged data (heartbeat mode)
  const scenarioA1 = await measureScenario(ROUNDS, async () => {
    await act(async () => {
      await routerProps().session.refresh(env.deps, false, false);
    });
  });

  // Scenario A2: Home refresh with changed meal data (dashboard updates)
  const srcPhoto = await writeFakePhoto(env.srcDir, 'extra.jpg');
  const scenarioA2 = await measureScenario(ROUNDS, async (round) => {
    await submitPhoto(env.deps, {
      clientOpId: `refresh-change-${round}`,
      sourceUri: srcPhoto,
      captureSource: 'camera',
      width: 640,
      height: 480,
      capturedAtUtc: env.clock.t + 1000 + round * 1000,
      captureTzOffsetMin: 480,
    });
    await act(async () => {
      await routerProps().session.refresh(env.deps, true, true);
    });
  });

  // Scenario B1: Recognition status change on Home (runQueue with jobId: running false->true->false, operations {}->{id:'running'}->{})
  let releaseJob: (() => void) | null = null;
  const installControllableQueue = () => {
    jest.mocked(runPendingJobs).mockImplementation(async (_d, _opts?: RunOptions) => {
      await new Promise<void>(resolve => { releaseJob = resolve; });
      return { ...summary, processed: 1 };
    });
  };
  const restoreInstantQueue = () => {
    jest.mocked(runPendingJobs).mockImplementation(async () => summary);
  };
  installControllableQueue();
  const scenarioB1 = await measureScenario(ROUNDS, async (round) => {
    let runPromise!: Promise<void>;
    await act(async () => {
      runPromise = routerProps().queue.runQueue(env.deps, 'manual', `bench-job-${round}`);
      await Promise.resolve();
    });
    await waitFor(() => expect(releaseJob).not.toBeNull());
    await act(async () => {
      const done = releaseJob!;
      releaseJob = null;
      done();
      await runPromise;
    });
  });
  restoreInstantQueue();

  // Scenario C1: Unrelated state update on Home — network online toggle (false -> true)
  // Note: mockNetworkListener({ isConnected: false }) toggles online without starting queue;
  // then returning true updates online (and we also measure a pure offline->online pair with instant no-op queue,
  // plus a pure offline-only / online-isolated check via C2).
  const scenarioC1 = await measureScenario(ROUNDS, async () => {
    await act(async () => { mockNetworkListener!({ isConnected: false, isInternetReachable: false }); });
    await act(async () => { mockNetworkListener!({ isConnected: true, isInternetReachable: true }); });
  });

  // Scenario C2: Unrelated state update on Home — HomeCalendar open & close (home.calendar false -> true -> false)
  const scenarioC2 = await measureScenario(ROUNDS, async () => {
    await act(async () => { routerProps().session.home.setCalendar(true); });
    await act(async () => { routerProps().session.home.setCalendar(false); });
  });

  // Navigate to MealRoute for Scenario B2 (recognition status change on MealRoute) & C3 (unrelated online toggle on MealRoute)
  await act(async () => {
    routerProps().nav.push({ name: 'meal', mealId: seededMealId });
  });
  await waitFor(() => expect(benchTracking.latestProps.MealRoute).toBeDefined());

  installControllableQueue();
  const scenarioB2 = await measureScenario(ROUNDS, async (round) => {
    let runPromise!: Promise<void>;
    await act(async () => {
      runPromise = routerProps().queue.runQueue(env.deps, 'manual', `meal-job-${round}`);
      await Promise.resolve();
    });
    await waitFor(() => expect(releaseJob).not.toBeNull());
    await act(async () => {
      const done = releaseJob!;
      releaseJob = null;
      done();
      await runPromise;
    });
  });
  restoreInstantQueue();

  const scenarioC3MealOnline = await measureScenario(ROUNDS, async () => {
    await act(async () => { mockNetworkListener!({ isConnected: false, isInternetReachable: false }); });
    await act(async () => { mockNetworkListener!({ isConnected: true, isInternetReachable: true }); });
  });

  // Navigate to Recipes tab for Scenario C4 (unrelated recipe AI draft updates on Recipes)
  await act(async () => {
    routerProps().nav.pop();
    routerProps().nav.push({ name: 'recipes' });
  });
  await waitFor(() => expect(benchTracking.latestProps.RecipeStack).toBeDefined());

  const scenarioC4RecipesDraft = await measureScenario(ROUNDS, async (round) => {
    await act(async () => { routerProps().recipes.openPanel(); });
    for (const draft of ['鸡', '鸡蛋', '鸡蛋汤']) {
      await act(async () => { routerProps().recipes.setDraft(`${draft}${round}`); });
    }
    await act(async () => { routerProps().recipes.collapsePanel(); });
  });

  const provenance = collectProvenance(__filename);
  const report = {
    item: 'P1-15',
    label,
    ...provenance,
    timestamp: new Date().toISOString(),
    rounds: ROUNDS,
    warmupRounds: 1,
    dataset: {
      daysSeeded: 15,
      mealsSeeded: 15,
      hasHealthProfile: true,
      viewport: '390x844@2x',
    },
    scenarios: {
      A1_home_refresh_unchanged: scenarioA1,
      A2_home_refresh_changed: scenarioA2,
      B1_queue_recognition_on_home: scenarioB1,
      B2_queue_recognition_on_meal_route: scenarioB2,
      C1_unrelated_online_toggle_on_home: scenarioC1,
      C2_unrelated_calendar_toggle_on_home: scenarioC2,
      C3_unrelated_online_toggle_on_meal_route: scenarioC3MealOnline,
      C4_unrelated_recipe_draft_on_recipes: scenarioC4RecipesDraft,
    },
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  await view.unmount();
}, 60_000);
