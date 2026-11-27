import { afterEach, expect, jest, test } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AccessibilityInfo, Animated, Text } from 'react-native';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { BackProvider, createBackRegistry, useBackInterceptor } from '../../src/ui/navigation/BackContext.tsx';
import { PAGE_SLIDE_MS, PageSlides } from '../../src/ui/navigation/PageSlides.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test('page exits retain mounted state until the slide finishes and can reverse on immediate reopening', async () => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const timing = Animated.timing;
  const motion = jest.spyOn(Animated, 'timing').mockImplementation((value, config) => timing(value, { ...config, useNativeDriver: false }));
  const registry = createBackRegistry();
  const mounted = jest.fn();
  const unmounted = jest.fn();
  const back = jest.fn();
  function Page({ title }: { title: string }) {
    useEffect(() => { mounted(title); return () => { unmounted(title); }; }, [title]);
    useBackInterceptor(true, () => { back(title); });
    return <Text accessibilityRole="header">{title}</Text>;
  }
  const settings = { key: '设置' };
  const general = { key: '通用设置' };
  const renderPages = (pages: readonly { key: string }[]) => <MoonlightProvider><BackProvider registry={registry}>
    <PageSlides pages={pages} renderPage={page => <Page title={page.key} />} />
  </BackProvider></MoonlightProvider>;
  const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(PAGE_SLIDE_MS + 32); });
  const view = await render(renderPages([]));
  await view.rerender(renderPages([settings]));
  expect(motion).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 1, duration: 250, useNativeDriver: true }));
  await settle();
  await view.rerender(renderPages([settings, general]));
  expect(screen.queryByRole('header', { name: '设置' })).toBeNull();
  expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
  expect(registry.dispatch()).toBe(true);
  expect(back).toHaveBeenLastCalledWith('通用设置');
  await settle();

  await view.rerender(renderPages([settings]));
  expect(motion).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 0, duration: 250, useNativeDriver: true }));
  expect(screen.getByRole('header', { name: '设置' })).toBeTruthy();
  expect(screen.queryByRole('header', { name: '通用设置' })).toBeNull();
  expect(screen.getByText('通用设置', { includeHiddenElements: true })).toBeTruthy();
  expect(registry.dispatch()).toBe(true);
  expect(back).toHaveBeenLastCalledWith('设置');
  await act(async () => { await jest.advanceTimersByTimeAsync(80); });
  await view.rerender(renderPages([settings, general]));
  await settle();
  expect(screen.getByRole('header', { name: '通用设置' })).toBeTruthy();
  expect(mounted.mock.calls).toEqual([['设置'], ['通用设置']]);
  expect(unmounted).not.toHaveBeenCalled();

  await view.rerender(renderPages([settings]));
  await act(async () => { await jest.advanceTimersByTimeAsync(PAGE_SLIDE_MS - 32); });
  expect(unmounted).not.toHaveBeenCalled();
  await settle();
  expect(screen.queryByText('通用设置', { includeHiddenElements: true })).toBeNull();
  expect(unmounted.mock.calls).toEqual([['通用设置']]);
});

test('the system reduce-motion preference switches pages immediately', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const motion = jest.spyOn(Animated, 'timing');
  const renderPages = (pages: readonly { key: string }[]) => <MoonlightProvider>
    <PageSlides pages={pages} renderPage={page => <Text accessibilityRole="header">{page.key}</Text>} />
  </MoonlightProvider>;
  const view = await render(renderPages([]));
  await view.rerender(renderPages([{ key: '健康档案' }]));
  expect(screen.getByRole('header', { name: '健康档案' })).toBeTruthy();
  await view.rerender(renderPages([]));
  expect(screen.queryByText('健康档案', { includeHiddenElements: true })).toBeNull();
  expect(motion).not.toHaveBeenCalled();
});
