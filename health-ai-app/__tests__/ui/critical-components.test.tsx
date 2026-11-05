import { describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useReducer } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { currentRoute, initialNav, navReducer, resolveBack } from '../../src/app/navigation/stack.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { OreaTabs } from '../../src/ui/oura/OreaTabs.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

describe('Orea bottom navigation', () => {
  test('tab presses change the active route and nested back returns to the previous route', async () => {
    const onPickSource = jest.fn((source: 'camera' | 'library') => { void source; });
    function NavigationHarness() {
      const [state, dispatch] = useReducer(navReducer, initialNav());
      const route = currentRoute(state);
      const active = route.name as 'home' | 'records' | 'exercise' | 'me';
      return <>
        <Text accessibilityRole="header">当前页面：{route.name}</Text>
        <OreaTabs active={active as 'home' | 'records' | 'exercise' | 'me'} onPickSource={onPickSource}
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
    await fireEvent.press(screen.getByRole('button', { name: '运动' }));
    expect(screen.getByText('当前页面：exercise')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '我的' }));
    expect(screen.getByText('当前页面：me')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '记录一餐' }));
    expect(onPickSource).toHaveBeenCalledWith('camera');
    await fireEvent.press(screen.getByRole('button', { name: '打开餐食详情' }));
    expect(screen.getByText('当前页面：meal')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '模拟系统返回' }));
    expect(screen.getByText('当前页面：me')).toBeTruthy();
  });

  test('选中态没有底色块：只有图标、标签字色字重和 4dp 圆点变化', async () => {
    await render(<Providers><OreaTabs active="records" onSelect={() => undefined} onPickSource={() => undefined} /></Providers>);
    const diet = screen.getByRole('button', { name: '饮食' });
    expect(diet.props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: '首页' }).props.accessibilityState.selected).toBe(false);
    expect(StyleSheet.flatten(diet.props.style).backgroundColor).toBeUndefined();
    // 选中项里唯一有底色的是 4×4 圆点，不能再有任何指示器胶囊或整列色块。
    const filled = diet.queryAll(node => {
      const fill = typeof node.type === 'string' ? StyleSheet.flatten(node.props.style)?.backgroundColor : undefined;
      return !!fill && fill !== 'transparent';
    });
    expect(filled.map(node => { const st = StyleSheet.flatten(node.props.style); return [st.width, st.height]; })).toEqual([[4, 4]]);
    expect(StyleSheet.flatten(screen.getByText('饮食').props.style)).toMatchObject({ color: '#17243B', fontWeight: '600' });
    expect(StyleSheet.flatten(screen.getByText('首页').props.style)).toMatchObject({ color: '#5F6B7E', fontWeight: '400' });
  });
});
