import { afterEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Route } from '../../src/app/navigation/stack.ts';
import { RootTabs } from '../../src/app/overlays/RootTabs.tsx';
import { RECIPES } from '../../src/domain/recipes/catalog.ts';
import { RecipeDetailScreen } from '../../src/features/recipes/RecipeDetailScreen.tsx';
import { RecipeStack } from '../../src/features/recipes/RecipeStack.tsx';
import { useRecipeSession } from '../../src/features/recipes/useRecipeSession.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { BackProvider, createBackRegistry } from '../../src/ui/navigation/BackContext.tsx';
import { colors } from '../../src/ui/qingshi/index.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
afterEach(() => { jest.useRealTimers(); });

test('详情退场时恢复 AI 对话和草稿，详情仍接管系统返回键', async () => {
  jest.useFakeTimers();
  const registry = createBackRegistry();
  const egg = RECIPES.find(recipe => recipe.name === '炒滑蛋')!;
  function Harness() {
    const session = useRecipeSession(null);
    const [id, setId] = useState<string | null>(null);
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <BackProvider registry={registry}>
        <MoonlightProvider>
          <RecipeStack session={session} hasKey recipeId={id} onOpenRecipe={setId} onBack={() => setId(null)} onOpenKey={jest.fn()} />
        </MoonlightProvider>
      </BackProvider>
    </SafeAreaProvider>;
  }
  await render(<Harness />);
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), egg.name);
  await fireEvent.press(screen.getByRole('button', { name: 'AI 推荐食谱' }));
  await fireEvent.changeText(screen.getByTestId('recipe-assistant-input'), '晚饭的草稿');
  await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，素菜' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(600); });
  const input = () => screen.queryByTestId('recipe-assistant-input', { includeHiddenElements: true });
  expect(input()).toBeNull();

  const originalTiming = Animated.timing;
  let finishExit: (() => void) | undefined;
  const timing = jest.spyOn(Animated, 'timing').mockImplementation((value, config) =>
    config.toValue === 0 && config.duration === 220
      ? { start: callback => { finishExit = () => callback?.({ finished: true }); }, stop: jest.fn(), reset: jest.fn() }
      : originalTiming(value, config));
  try {
    await act(async () => { expect(registry.dispatch()).toBe(true); });
    expect(finishExit).toBeDefined();
    expect(screen.getByRole('header', { name: egg.name })).toBeTruthy();
    expect(input()?.props.value).toBe('晚饭的草稿');
    expect(screen.queryByTestId('recipe-assistant-input')).toBeNull();
    await act(async () => { expect(registry.dispatch()).toBe(true); });
    await act(async () => { finishExit!(); });
    expect(screen.queryByRole('header', { name: egg.name })).toBeNull();
    expect(screen.getByTestId('recipe-assistant-input').props.value).toBe('晚饭的草稿');
    expect(timing.mock.calls.some(([, config]) => config.duration === 160)).toBe(false);
  } finally {
    timing.mockRestore();
  }
});

test('食谱详情退出期间，AI 按钮与底栏渐隐层保持在列表内', async () => {
  jest.useFakeTimers();
  function Harness() {
    const session = useRecipeSession(null);
    const [id, setId] = useState<string | null>(null);
    const route: Route = id ? { name: 'recipe', recipeId: id } : { name: 'recipes' };
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <MoonlightProvider>
        <View style={{ flex: 1, zIndex: id ? 1 : 0 }}>
          <RecipeStack session={session} hasKey recipeId={id} onOpenRecipe={setId} onBack={() => setId(null)} onOpenKey={jest.fn()} />
        </View>
        <RootTabs route={route} dispatch={jest.fn()} pick={jest.fn<() => Promise<void>>()} homeDate={null} />
      </MoonlightProvider>
    </SafeAreaProvider>;
  }

  await render(<Harness />);
  const fadeNodes = () => screen.root!.queryAll(node => node.props.fill?.brushRef?.startsWith('edge'));
  const fade = fadeNodes()[0]!;
  const assistant = screen.getByTestId('recipe-assistant-card');
  const assistantButton = () => screen.queryByRole('button', { name: 'AI 推荐食谱' });
  const list = screen.getByTestId('recipe-list');
  let listLayer = list.parent;
  while (listLayer && listLayer.props.accessibilityElementsHidden === undefined) listLayer = listLayer.parent;
  const expectSameListFade = () => {
    expect(fadeNodes()).toHaveLength(1);
    expect(fadeNodes()[0]).toBe(fade);
    expect(listLayer?.queryAll(node => node === fade)).toHaveLength(1);
  };
  expectSameListFade();
  await fireEvent(listLayer!, 'layout', { nativeEvent: { layout: { height: 784 } } });
  await fireEvent.changeText(screen.getByLabelText('搜索菜名'), '炒滑蛋');
  await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，素菜' }));
  expect(screen.getByRole('header', { name: '炒滑蛋' })).toBeTruthy();
  expect(screen.getByTestId('recipe-assistant-card', { includeHiddenElements: true })).toBe(assistant);
  expect(assistantButton()).toBeNull();
  expect(listLayer?.props.pointerEvents).toBe('none');
  expectSameListFade();
  expect(StyleSheet.flatten(listLayer!.props.style)).toEqual({ height: 784 });
  await act(async () => { await jest.advanceTimersByTimeAsync(600); });
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(screen.queryByRole('header', { name: '炒滑蛋' })).toBeNull();
  expect(screen.getByTestId('recipe-assistant-card')).toBe(assistant);
  expect(assistantButton()).toBeTruthy();
  expectSameListFade();
});

test('食谱详情飞回退出时先还原卡片封面再卸载，且系统返回键与快速返回不重复触发', async () => {
  jest.useFakeTimers();
  const egg = RECIPES.find(r => r.name === '炒滑蛋')!;
  const events: string[] = [];
  const registry = createBackRegistry();
  const onBack = jest.fn(() => { events.push('back'); });
  const onDishTaken = jest.fn((taken: boolean) => { events.push(`taken:${taken}`); });

  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <BackProvider registry={registry}>
      <MoonlightProvider>
        <RecipeDetailScreen recipeId={egg.id} origin={{ x: 213, y: 277, size: 145 }} onDishTaken={onDishTaken} onBack={onBack} />
      </MoonlightProvider>
    </BackProvider>
  </SafeAreaProvider>);

  // 等待进入动画完成，封面进入飞行态。
  await act(async () => { await jest.advanceTimersByTimeAsync(600); });
  expect(events).toEqual(['taken:true']);

  // 系统返回键触发退出；退出期间连续再按返回键只拦截不重复触发。
  await act(async () => {
    expect(registry.dispatch()).toBe(true);
    expect(registry.dispatch()).toBe(true);
  });
  // 动画跑完后先归还卡片封面，再经一帧交接回调 onBack。
  await act(async () => { await jest.advanceTimersByTimeAsync(360); });
  expect(events).toEqual(['taken:true', 'taken:false', 'back']);
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('首次读取结束直接显示实底详情，缓存后重开仍从卡片起飞', async () => {
  jest.useFakeTimers();
  const egg = { ...RECIPES.find(recipe => recipe.name === '炒滑蛋')!, cover_revision: 'a'.repeat(24) };
  const result = { value: egg, cached: false };
  let cached: typeof egg | undefined;
  let finishLoad!: (value: typeof result) => void;
  const catalog = {
    cover: () => 'https://example.invalid/cover',
    cacheBytes: async () => 0,
    clearCache: async () => undefined,
    list: async () => ({ value: { recipes: [egg], catalog_version: '1' }, cached: false }),
    detail: () => cached ? Promise.resolve({ value: cached, cached: true }) : new Promise<typeof result>(resolve => { finishLoad = resolve; }),
    peek: () => cached,
  };
  const events: string[] = [];
  const onDishTaken = (taken: boolean) => { events.push(`taken:${taken}`); };
  const onBack = () => { events.push('back'); };
  const origin = { x: 213, y: 277, size: 145 };
  const draw = (open: boolean) => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>
      {open ? <RecipeDetailScreen recipeId={egg.id} catalog={catalog} origin={origin} onDishTaken={onDishTaken} onBack={onBack} /> : null}
    </MoonlightProvider>
  </SafeAreaProvider>;
  const backdropOpacity = () => {
    const backdrops = screen.root!.queryAll(node => {
      const style = StyleSheet.flatten(node.props.style);
      return node.props.pointerEvents === 'none' && style?.backgroundColor === colors.background
        && style.position === 'absolute' && style.top === 0 && style.bottom === 0;
    });
    expect(backdrops).toHaveLength(1);
    return StyleSheet.flatten(backdrops[0]!.props.style).opacity;
  };
  const loadCover = () => fireEvent(screen.getByLabelText('炒滑蛋的成品图'), 'load');

  const app = await render(draw(false));
  await app.rerender(draw(true));
  await act(async () => { await jest.advanceTimersByTimeAsync(1); });
  expect(screen.getByText('正在读取做法…')).toBeTruthy();
  await act(async () => { cached = egg; finishLoad(result); });
  expect(screen.queryByText('正在读取做法…')).toBeNull();
  expect(backdropOpacity()).toBe(1);
  await act(async () => { await jest.advanceTimersByTimeAsync(120); });
  await loadCover();
  expect(events).toEqual([]);

  // 盖住列表进入详情后，已就绪的封面仍可飞回原卡片。
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(360); });
  expect(events).toEqual(['taken:true', 'taken:false', 'back']);
  await app.rerender(draw(false));

  events.length = 0;
  await app.rerender(draw(true));
  expect(screen.queryByText('正在读取做法…')).toBeNull();
  expect(backdropOpacity()).toBe(0);
  expect(events).toEqual([]);
  await loadCover();
  expect(events).toEqual(['taken:true']);
});

test('食谱详情首帧未起飞前快速返回立即退出，连续进出保留分类且不重载食谱列表', async () => {
  jest.useFakeTimers();
  const egg = RECIPES.find(r => r.name === '炒滑蛋')!;
  const listCalls = jest.fn(async () => ({ value: { recipes: [{ ...egg, cover_revision: 'a'.repeat(24) }], catalog_version: '1' }, cached: false }));
  const detailCalls = jest.fn(async () => ({ value: { ...egg, cover_revision: 'a'.repeat(24) }, cached: false }));
  const catalog = {
    cover: (row: { id: string }) => `https://example.invalid/${row.id}`,
    cacheBytes: async () => 0,
    clearCache: async () => undefined,
    list: listCalls,
    detail: detailCalls,
    peek: () => ({ ...egg, cover_revision: 'a'.repeat(24) }),
  };

  function Harness() {
    const session = useRecipeSession(null);
    const [id, setId] = useState<string | null>(null);
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <MoonlightProvider>
        <RecipeStack session={session} hasKey catalog={catalog} online recipeId={id} onOpenRecipe={setId} onBack={() => setId(null)} onOpenKey={jest.fn()} />
      </MoonlightProvider>
    </SafeAreaProvider>;
  }

  await render(<Harness />);
  await act(async () => { await jest.advanceTimersByTimeAsync(50); });
  await fireEvent.press(screen.getByRole('button', { name: '类别：素菜' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(50); });
  const initialListCalls = listCalls.mock.calls.length;

  // 第一次：刚打开（120ms 启动计时前）立即返回，短退场快速回到列表且不卡满 320ms。
  await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，素菜' }));
  expect(screen.getByRole('header', { name: '炒滑蛋' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(100); });
  expect(screen.queryByRole('header', { name: '炒滑蛋' })).toBeNull();

  // 第二次：完整进入并退出，列表分类保持选中，不重新请求列表数据。
  await fireEvent.press(screen.getByRole('button', { name: '炒滑蛋，素菜' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(600); });
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(screen.queryByRole('header', { name: '炒滑蛋' })).toBeNull();
  expect(screen.getByRole('button', { name: '类别：素菜' }).props.accessibilityState.selected).toBe(true);
  expect(listCalls).toHaveBeenCalledTimes(initialListCalls);
});
