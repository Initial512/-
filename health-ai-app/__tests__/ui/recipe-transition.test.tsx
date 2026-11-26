import { afterEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Route } from '../../src/app/navigation/stack.ts';
import { RootTabs } from '../../src/app/overlays/RootTabs.tsx';
import { RecipeStack } from '../../src/features/recipes/RecipeStack.tsx';
import { useRecipeSession } from '../../src/features/recipes/useRecipeSession.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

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
