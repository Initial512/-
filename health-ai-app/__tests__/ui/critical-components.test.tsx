import { describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useReducer } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { currentRoute, initialNav, navReducer, resolveBack } from '../../src/app/navigation/stack.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { QingshiTabs } from '../../src/ui/qingshi/QingshiTabs.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

describe('Qingshi bottom navigation', () => {
  test('tab presses change the active route and nested back returns to the previous route', async () => {
    const onPickSource = jest.fn((source: 'camera' | 'library') => { void source; });
    function NavigationHarness() {
      const [state, dispatch] = useReducer(navReducer, initialNav());
      const route = currentRoute(state);
      const active = route.name as 'home' | 'records' | 'recipes' | 'me';
      return <>
        <Text accessibilityRole="header">当前页面：{route.name}</Text>
        <QingshiTabs active={active as 'home' | 'records' | 'recipes' | 'me'} onPickSource={onPickSource}
          onSelect={(tab) => {
            const next = tab === 'records' ? { name: 'records' as const, date: null } : { name: tab };
            dispatch({ type: 'reset', stack: tab === 'home' ? [next] : [{ name: 'home' }, next] });
          }} />
        <Pressable accessibilityRole="button" accessibilityLabel="打开餐食详情" onPress={() => dispatch({ type: 'push', route: { name: 'meal', mealId: 'ui-meal' } })} />
        <Pressable accessibilityRole="button" accessibilityLabel="模拟系统返回" onPress={() => {
          if (resolveBack(state, false) === 'pop') dispatch({ type: 'pop' });
        }} />
      </>;
    }
    await render(<Providers><NavigationHarness /></Providers>);

    await fireEvent.press(screen.getByRole('button', { name: '饮食' }));
    expect(screen.getByText('当前页面：records')).toBeTruthy();
    expect(screen.getByRole('button', { name: '饮食' }).props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: '食谱' }));
    expect(screen.getByText('当前页面：recipes')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '我的' }));
    expect(screen.getByText('当前页面：me')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
    expect(onPickSource).toHaveBeenCalledWith('camera');
    await fireEvent.press(screen.getByRole('button', { name: '打开餐食详情' }));
    expect(screen.getByText('当前页面：meal')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '模拟系统返回' }));
    expect(screen.getByText('当前页面：me')).toBeTruthy();
  });

  test('选中项展开出名字，下面只有一块浅色滑块；未选中只显示图标', async () => {
    await render(<Providers><QingshiTabs active="records" onSelect={() => undefined} onPickSource={() => undefined} /></Providers>);
    const diet = screen.getByRole('button', { name: '饮食' });
    expect(diet.props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: '首页' }).props.accessibilityState.selected).toBe(false);
    // 按钮自己不带底色；量到宽度之后才画滑块，整条栏只有一块。
    expect(StyleSheet.flatten(diet.props.style).backgroundColor).toBeUndefined();
    expect(screen.queryByTestId('tab-tile')).toBeNull();
    await fireEvent(screen.getByTestId('tab-row'), 'layout', { nativeEvent: { layout: { width: 350, height: 52 } } });
    const tiles = screen.getAllByTestId('tab-tile');
    expect(tiles).toHaveLength(1);
    expect(StyleSheet.flatten(tiles[0]!.props.style)).toMatchObject({ backgroundColor: '#E7EEF7', width: 64, height: 40 });
    expect(StyleSheet.flatten(screen.getByText('饮食').props.style)).toMatchObject({ color: '#17243B', fontWeight: '600', opacity: 1 });
    expect(StyleSheet.flatten(screen.getByText('首页').props.style)).toMatchObject({ opacity: 0 });
  });
});
