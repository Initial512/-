import { afterEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Route } from '../../src/app/navigation/stack.ts';
import { RootTabs } from '../../src/app/overlays/RootTabs.tsx';
import { RECIPES } from '../../src/domain/recipes/catalog.ts';
import { RecipeDetailScreen } from '../../src/features/recipes/RecipeDetailScreen.tsx';
import { RecipeStack } from '../../src/features/recipes/RecipeStack.tsx';
import { useRecipeSession } from '../../src/features/recipes/useRecipeSession.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { BackProvider, createBackRegistry } from '../../src/ui/navigation/BackContext.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
afterEach(() => { jest.useRealTimers(); });

test('食谱详情退出期间，底栏渐隐层保持在同一个列表容器内', async () => {
  jest.useFakeTimers();
  function Harness() {
    const session = useRecipeSession(null, jest.fn());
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
  expectSameListFade();
  expect(StyleSheet.flatten(listLayer!.props.style)).toEqual({ height: 784 });
  await act(async () => { await jest.advanceTimersByTimeAsync(600); });
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(screen.queryByRole('header', { name: '炒滑蛋' })).toBeNull();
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
    const session = useRecipeSession(null, jest.fn());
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
