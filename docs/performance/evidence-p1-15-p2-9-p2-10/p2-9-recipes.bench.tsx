import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React, { Profiler, useState } from 'react';
import { FlatList } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as catalogModule from '../../../health-ai-app/src/domain/recipes/catalog.ts';
import { RECIPES } from '../../../health-ai-app/src/domain/recipes/catalog.ts';
import { RecipeStack } from '../../../health-ai-app/src/features/recipes/RecipeStack.tsx';
import { useRecipeSession, type RecipeSession } from '../../../health-ai-app/src/features/recipes/useRecipeSession.ts';
import { MoonlightProvider } from '../../../health-ai-app/src/ui/moonlight/theme.tsx';
import { collectProvenance } from './provenance.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

interface BenchCounters {
  flatListRenders: number;
  renderItemRefChanges: number;
  renderItemCalls: number;
  recipeCardRenders: number;
  detailCoverCalls: number;
  profilerCommits: number;
  profilerActualMs: number;
  profilerBaseMs: number;
}

const counters: BenchCounters = {
  flatListRenders: 0,
  renderItemRefChanges: 0,
  renderItemCalls: 0,
  recipeCardRenders: 0,
  detailCoverCalls: 0,
  profilerCommits: 0,
  profilerActualMs: 0,
  profilerBaseMs: 0,
};

let collecting = false;
const trackedRenderItems = new WeakMap<Function, Function>();
let lastSeenRenderItem: unknown = null;

function resetCounters() {
  counters.flatListRenders = 0;
  counters.renderItemRefChanges = 0;
  counters.renderItemCalls = 0;
  counters.recipeCardRenders = 0;
  counters.detailCoverCalls = 0;
  counters.profilerCommits = 0;
  counters.profilerActualMs = 0;
  counters.profilerBaseMs = 0;
}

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

const origFlatListRender = FlatList.prototype.render;
let categoryLabelSpy: jest.SpiedFunction<typeof catalogModule.categoryLabel>;

beforeEach(() => {
  jest.useRealTimers();
  collecting = false;
  lastSeenRenderItem = null;
  resetCounters();

  // Spy on FlatList.prototype.render to observe:
  // 1) whether FlatList itself re-rendered (PureComponent miss),
  // 2) whether the renderItem prop reference changed,
  // 3) how many times the renderItem callback is actually invoked (via a WeakMap-memoized wrapper preserving reference identity).
  jest.spyOn(FlatList.prototype, 'render').mockImplementation(function (this: FlatList<unknown>) {
    if (collecting) counters.flatListRenders += 1;
    const orig = this.props.renderItem as ((info: unknown) => React.ReactElement | null) | null | undefined;
    if (typeof orig === 'function') {
      if (collecting && lastSeenRenderItem !== null && lastSeenRenderItem !== orig) {
        counters.renderItemRefChanges += 1;
      }
      lastSeenRenderItem = orig;
      let wrapped = trackedRenderItems.get(orig);
      if (!wrapped) {
        wrapped = (info: unknown) => {
          if (collecting) counters.renderItemCalls += 1;
          return orig(info);
        };
        trackedRenderItems.set(orig, wrapped);
      }
      const origProps = this.props;
      // Temporarily expose wrapped renderItem without mutating reference semantics across renders
      Object.defineProperty(this, 'props', {
        configurable: true,
        value: { ...origProps, renderItem: wrapped },
      });
      try {
        return origFlatListRender.call(this);
      } finally {
        Object.defineProperty(this, 'props', {
          configurable: true,
          value: origProps,
        });
      }
    }
    return origFlatListRender.call(this);
  });

  // In RecipesScreen.tsx, categoryLabel() is called inside RecipeCard (2 calls per RecipeCard render) and nowhere else in RecipesScreen.
  // In RecipeDetailScreen, RecipeBody also calls categoryLabel(), so for detail-open/return scenarios we use remote catalog.cover() which is called exclusively by RecipeCard (1 call per RecipeCard render).
  const origCategoryLabel = catalogModule.categoryLabel;
  categoryLabelSpy = jest.spyOn(catalogModule, 'categoryLabel').mockImplementation((c) => origCategoryLabel(c));
});

afterEach(() => {
  collecting = false;
  jest.restoreAllMocks();
});

async function runMeasuredRounds(rounds: number, fn: (round: number) => Promise<void>) {
  const samples: BenchCounters[] = [];
  for (let r = 0; r < rounds + 1; r += 1) {
    resetCounters();
    collecting = true;
    await fn(r);
    collecting = false;
    if (r === 0) continue; // warmup
    samples.push({ ...counters });
  }
  return {
    rounds,
    flatListRendersMean: mean(samples.map(s => s.flatListRenders)),
    renderItemRefChangesMean: mean(samples.map(s => s.renderItemRefChanges)),
    renderItemCallsMean: mean(samples.map(s => s.renderItemCalls)),
    recipeCardRendersMean: mean(samples.map(s => s.recipeCardRenders)),
    detailCoverCallsMean: mean(samples.map(s => s.detailCoverCalls)),
    profilerCommitsMean: mean(samples.map(s => s.profilerCommits)),
    profilerActualMsMean: mean(samples.map(s => s.profilerActualMs)),
    profilerActualMsP50: percentile(samples.map(s => s.profilerActualMs), 50),
    profilerActualMsP95: percentile(samples.map(s => s.profilerActualMs), 95),
    profilerBaseMsMean: mean(samples.map(s => s.profilerBaseMs)),
  };
}

test('P2-9 RecipesScreen inline renderItem vs RecipeCard render benchmark', async () => {
  const ROUNDS = Number(process.env.BENCH_ROUNDS ?? '10');
  const label = process.env.BENCH_LABEL ?? 'ad-hoc';
  const outPath = process.env.BENCH_OUT ?? join(tmpdir(), `p2-9-${label}-${Date.now()}.json`);

  // Tag list rows vs detail/peek rows separately so catalog.cover() distinguishes RecipeCard renders from RecipeDetailScreen hero cover calls.
  const listRows = RECIPES.map(r => ({ ...r, cover_revision: 'a'.repeat(24), __coverRole: 'card' as const }));
  const detailRows = RECIPES.map(r => ({ ...r, cover_revision: 'a'.repeat(24), __coverRole: 'detail' as const }));
  const listById = new Map(listRows.map(r => [r.id, r]));
  const detailById = new Map(detailRows.map(r => [r.id, r]));
  const coverFn = jest.fn((row: { id: string; __coverRole?: 'card' | 'detail' }) => {
    if (collecting) {
      if (row.__coverRole === 'detail') counters.detailCoverCalls += 1;
      else counters.recipeCardRenders += 1;
    }
    return `https://example.invalid/${row.id}.webp`;
  });
  const catalog = {
    cover: coverFn,
    cacheBytes: async () => 0,
    clearCache: async () => undefined,
    list: async (query: string, category: catalogModule.RecipeCategory | null) => {
      const filtered = catalogModule.filterRecipes(query, category).map(r => listById.get(r.id)!);
      return { value: { recipes: filtered, catalog_version: '1' }, cached: true };
    },
    detail: async (id: string) => ({ value: detailById.get(id) ?? detailRows[0]!, cached: true }),
    peek: (id: string) => detailById.get(id),
  };

  let latestSession!: RecipeSession;
  let setHarnessState!: (patch: Partial<{ online: boolean; hasKey: boolean; recipeId: string | null; parentTick: number }>) => void;

  const onOpenKey = jest.fn();
  const onBackRef = { current: () => undefined as void };

  function BenchHarness() {
    const session = useRecipeSession(null);
    latestSession = session;
    const [st, setSt] = useState<{ online: boolean; hasKey: boolean; recipeId: string | null; parentTick: number }>({
      online: true,
      hasKey: true,
      recipeId: null,
      parentTick: 0,
    });
    setHarnessState = (patch) => setSt(prev => ({ ...prev, ...patch }));
    const openRecipe = React.useCallback((id: string) => setSt(prev => ({ ...prev, recipeId: id })), []);
    const back = React.useCallback(() => setSt(prev => ({ ...prev, recipeId: null })), []);
    onBackRef.current = back;
    return (
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <MoonlightProvider>
          <Profiler
            id="RecipeStack"
            onRender={(_id, _phase, actualDuration, baseDuration) => {
              if (!collecting) return;
              counters.profilerCommits += 1;
              counters.profilerActualMs += actualDuration;
              counters.profilerBaseMs += baseDuration;
            }}
          >
            <RecipeStack
              session={session}
              catalog={catalog}
              managed
              online={st.online}
              hasKey={st.hasKey}
              recipeId={st.recipeId}
              onOpenRecipe={openRecipe}
              onBack={back}
              onOpenKey={onOpenKey}
            />
          </Profiler>
        </MoonlightProvider>
      </SafeAreaProvider>
    );
  }

  const view = await render(<BenchHarness />);
  await waitFor(() => expect(coverFn.mock.calls.length).toBeGreaterThanOrEqual(10), { timeout: 5000 });
  const initialRenderedCards = coverFn.mock.calls.length;

  // Scenario 1a: Unrelated state change — hasKey toggle (true -> false -> true)
  const s1aHasKey = await runMeasuredRounds(ROUNDS, async () => {
    await act(async () => { setHarnessState({ hasKey: false }); });
    await act(async () => { setHarnessState({ hasKey: true }); });
  });

  // Scenario 1b: Unrelated state change — online toggle (true -> false -> true)
  const s1bOnline = await runMeasuredRounds(ROUNDS, async () => {
    await act(async () => { setHarnessState({ online: false }); });
    await act(async () => { setHarnessState({ online: true }); });
  });

  // Scenario 1c: Unrelated state change — AI assistant panel open + 3 draft edits + collapse
  const s1cAssistantDraft = await runMeasuredRounds(ROUNDS, async (round) => {
    await act(async () => { latestSession.openPanel(); });
    await act(async () => { latestSession.setDraft(`晚${round}`); });
    await act(async () => { latestSession.setDraft(`晚餐${round}`); });
    await act(async () => { latestSession.setDraft(`晚餐吃啥${round}`); });
    await act(async () => { latestSession.collapsePanel(); });
  });

  // Scenario 2: Search (input '鸡' -> '鸡蛋' -> clear '') — wait for 250ms debounce + async catalog.list to settle
  const searchInput = screen.getByLabelText('搜索菜名');
  const eggDish = RECIPES.find(r => r.name.includes('鸡蛋'))!;
  const chickenDish = RECIPES.find(r => r.name.includes('鸡'))!;
  const s2Search = await runMeasuredRounds(ROUNDS, async () => {
    await act(async () => { fireEvent.changeText(searchInput, '鸡'); });
    await waitFor(() => expect(screen.getByText(chickenDish.name)).toBeTruthy(), { timeout: 2000 });
    await act(async () => { fireEvent.changeText(searchInput, '鸡蛋'); });
    await waitFor(() => expect(screen.getByText(eggDish.name)).toBeTruthy(), { timeout: 2000 });
    await act(async () => { fireEvent.changeText(searchInput, ''); });
    await waitFor(() => expect(screen.getByText(RECIPES[0]!.name)).toBeTruthy(), { timeout: 2000 });
  });

  // Scenario 3: Category switch ('meat_dish' -> 'vegetable_dish' -> 'all') — wait for each async list to settle
  const firstMeat = RECIPES.find(r => r.category === 'meat_dish')!;
  const firstVeg = RECIPES.find(r => r.category === 'vegetable_dish')!;
  const s3Category = await runMeasuredRounds(ROUNDS, async () => {
    await fireEvent.press(screen.getByRole('button', { name: '类别：荤菜' }));
    await waitFor(() => expect(screen.getByText(firstMeat.name)).toBeTruthy(), { timeout: 2000 });
    await fireEvent.press(screen.getByRole('button', { name: '类别：素菜' }));
    await waitFor(() => expect(screen.getByText(firstVeg.name)).toBeTruthy(), { timeout: 2000 });
    await fireEvent.press(screen.getByRole('button', { name: '类别：全部' }));
    await waitFor(() => expect(screen.getByText(RECIPES[0]!.name)).toBeTruthy(), { timeout: 2000 });
  });

  // Scenario 4: Open recipe detail & return to list (via RecipeStack)
  const firstRecipe = RECIPES[0]!;
  const s4DetailReturn = await runMeasuredRounds(ROUNDS, async () => {
    await fireEvent.press(screen.getByRole('button', { name: `${firstRecipe.name}，${catalogModule.categoryLabel(firstRecipe.category)}` }));
    await waitFor(() => expect(screen.getByRole('button', { name: '返回上一页' })).toBeTruthy(), { timeout: 2000 });
    await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '返回上一页' })).toBeNull(), { timeout: 2000 });
  });

  const provenance = collectProvenance(__filename);
  const report = {
    item: 'P2-9',
    label,
    ...provenance,
    timestamp: new Date().toISOString(),
    rounds: ROUNDS,
    warmupRounds: 1,
    dataset: {
      totalRecipes: RECIPES.length,
      initialMountedCards: initialRenderedCards,
      columns: 2,
      windowSize: 5,
      viewport: '390x844',
      mode: 'remote_catalog_321_rows',
    },
    scenarios: {
      '1a_unrelated_hasKey_toggle': s1aHasKey,
      '1b_unrelated_online_toggle': s1bOnline,
      '1c_unrelated_assistant_draft': s1cAssistantDraft,
      '2_search_flow': s2Search,
      '3_category_switch': s3Category,
      '4_detail_open_and_return': s4DetailReturn,
    },
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  await view.unmount();
}, 90_000);
