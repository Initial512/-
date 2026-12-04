import { describe, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard, type DashboardMeal } from '../../src/domain/dashboard/dashboard.ts';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { BackProvider, createBackRegistry } from '../../src/ui/navigation/BackContext.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { CONTENT_FADE_MS } from '../../src/ui/qingshi/premium/Skeleton.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

const today = '2026-10-26';
const base: DashboardMeal = {
  id: 'm1', capturedAt: Date.UTC(2026, 9, 26, 4, 0), tzOffset: 480, mealType: null,
  status: 'completed', names: ['米饭'], photoPath: null, nutrition: { kcal: 200, low: 180, high: 220, protein: 4, fat: 1, carbs: 44 }, incomplete: false,
  recognition: { quality: 'reliable', candidateCount: 1 }, photoAvailable: false, captureSource: 'camera', jobState: 'completed',
};
const meals = [
  base,
  { ...base, id: 'm2', capturedAt: Date.UTC(2026, 9, 26, 4, 10), names: ['青菜'] },
  { ...base, id: 'm3', capturedAt: Date.UTC(2026, 9, 26, 4, 20), names: ['鸡蛋'] },
];
const row = (time: string) => screen.getByLabelText(new RegExp(`^${time}，`));

function setup(over: { onDeleteMeals?: (ids: string[]) => Promise<string[]>; date?: string; data?: DashboardMeal[] } = {}) {
  const registry = createBackRegistry();
  const onOpenMeal = jest.fn();
  const onDeleteMeals = over.onDeleteMeals ?? jest.fn(async (_ids: string[]) => [] as string[]);
  const wrap = (page?: ReactNode) => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider><BackProvider registry={registry}>{page}</BackProvider></MoonlightProvider>
  </SafeAreaProvider>;
  const page = (date = over.date ?? today, list: DashboardMeal[] | null = over.data ?? meals, loading = false) => (
    <RecordsScreen date={date} today={today} data={list ? aggregateDashboard(date, list, null) : null} loading={loading} error={false} recordDates={[today]}
      hasKey={false} keyPaused={false} toUri={(p) => p} onSelectDate={jest.fn()} onOpenMeal={onOpenMeal} onLibrary={jest.fn()}
      onBack={jest.fn()} onReload={jest.fn()} onDeleteMeals={onDeleteMeals} />
  );
  const ui = (...args: Parameters<typeof page>) => wrap(page(...args));
  return { registry, onOpenMeal, onDeleteMeals, ui, wrap };
}
const checked = (time: string) => row(time).props.accessibilityState?.checked;

test('records fade in once while date reads keep their own loading feedback', async () => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValueOnce(false);
  const timing = Animated.timing;
  const animations = jest.spyOn(Animated, 'timing').mockImplementation((value, config) => timing(value, { ...config, useNativeDriver: false }));
  const count = (duration: number) => animations.mock.calls.filter(([, config]) => config.duration === duration).length;
  try {
    const { ui, wrap } = setup();
    const view = await render(wrap());
    await view.rerender(ui(today, null, true));
    expect(screen.getByRole('progressbar', { name: '正在读取记录' })).toBeTruthy();
    expect(count(360)).toBe(1);

    await act(async () => { await jest.advanceTimersByTimeAsync(80); });
    await view.rerender(ui());
    expect(screen.getByText('热量摄入')).toBeTruthy();
    expect(row('12:00')).toBeTruthy();
    expect(count(CONTENT_FADE_MS)).toBe(0);
    await act(async () => { await jest.advanceTimersByTimeAsync(360); });
    expect(count(CONTENT_FADE_MS)).toBe(0);

    const previous = '2026-10-25';
    const previousMeals = meals.map(meal => ({ ...meal, capturedAt: meal.capturedAt - 86_400_000 }));
    await view.rerender(ui(previous, null, true));
    expect(screen.getByRole('progressbar', { name: '正在读取记录' })).toBeTruthy();
    await view.rerender(ui(previous, previousMeals));
    expect(count(CONTENT_FADE_MS)).toBe(2);

    await view.rerender(ui(previous, previousMeals, true));
    expect(row('12:00')).toBeTruthy();
    await view.rerender(ui(previous, previousMeals));
    expect(count(CONTENT_FADE_MS)).toBe(2);
    expect(count(360)).toBe(1);
  } finally {
    animations.mockRestore();
    jest.useRealTimers();
  }
});

describe('RecordsScreen long-press multi-select', () => {
  test('outside multi-select a tap still opens the meal detail', async () => {
    const { ui, onOpenMeal } = setup();
    await render(ui());
    await fireEvent.press(row('12:00'));
    expect(onOpenMeal).toHaveBeenCalledWith('m1');
    expect(screen.queryByText(/已选/)).toBeNull();
  });

  test('long press enters multi-select with that row selected; taps toggle without opening details', async () => {
    const { ui, onOpenMeal } = setup();
    await render(ui());
    await fireEvent(row('12:10'), 'longPress');
    expect(screen.getByText('已选 1 条')).toBeTruthy();
    expect(checked('12:10')).toBe(true);
    expect(checked('12:00')).toBe(false);

    await fireEvent.press(row('12:00'));
    expect(checked('12:00')).toBe(true);
    expect(screen.getByText('已选 2 条')).toBeTruthy();
    await fireEvent.press(row('12:10'));
    expect(checked('12:10')).toBe(false);
    expect(screen.getByText('已选 1 条')).toBeTruthy();
    expect(onOpenMeal).not.toHaveBeenCalled();
  });

  test('unchecking everything keeps multi-select with delete disabled; cancel clears the selection', async () => {
    const { ui, onOpenMeal } = setup();
    await render(ui());
    await fireEvent(row('12:00'), 'longPress');
    await fireEvent.press(row('12:00'));
    expect(screen.getByText('已选 0 条')).toBeTruthy();
    expect(screen.getByRole('button', { name: '删除' }).props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(row('12:20'));
    await fireEvent.press(screen.getByRole('button', { name: '取消' }));
    expect(screen.queryByText(/已选/)).toBeNull();
    await fireEvent.press(row('12:20'));
    expect(onOpenMeal).toHaveBeenCalledWith('m3');
    // Re-entering starts from only the long-pressed row.
    await fireEvent(row('12:00'), 'longPress');
    expect(screen.getByText('已选 1 条')).toBeTruthy();
    expect(checked('12:20')).toBe(false);
  });

  test('hardware back and date change both leave multi-select', async () => {
    const { ui, registry } = setup();
    const view = await render(ui());
    await fireEvent(row('12:00'), 'longPress');
    expect(registry.size()).toBe(1);
    await act(async () => { expect(registry.dispatch()).toBe(true); });
    expect(screen.queryByText(/已选/)).toBeNull();
    expect(registry.size()).toBe(0);

    await fireEvent(row('12:00'), 'longPress');
    expect(screen.getByText('已选 1 条')).toBeTruthy();
    await view.rerender(ui('2026-10-25', meals.map(m => ({ ...m, capturedAt: m.capturedAt - 86_400_000 }))));
    expect(screen.queryByText(/已选/)).toBeNull();
  });

  test('cancelling the confirmation deletes nothing', async () => {
    const { ui, onDeleteMeals } = setup();
    await render(ui());
    await fireEvent(row('12:00'), 'longPress');
    await fireEvent.press(row('12:10'));
    await fireEvent.press(screen.getByRole('button', { name: '删除' }));
    expect(screen.getByText('删除选中的 2 条饮食记录？')).toBeTruthy();
    expect(screen.queryByText(/将删除 2 条记录/)).toBeNull();
    expect(screen.queryByText(/删除后不能撤销/)).toBeNull();
    expect(screen.queryByText(/可能已收费/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '保留' }));
    expect(onDeleteMeals).not.toHaveBeenCalled();
    expect(screen.getByText('已选 2 条')).toBeTruthy();
  });

  test('a selection that includes an in-flight meal adds one billing line', async () => {
    const { ui } = setup({ data: [base, { ...meals[1]!, status: 'processing', jobState: 'processing', nutrition: null }] });
    await render(ui());
    await fireEvent(row('12:00'), 'longPress');
    await fireEvent.press(row('12:10'));
    await fireEvent.press(screen.getByRole('button', { name: '删除' }));
    expect(screen.getByText('有记录正在识别，可能已收费。')).toBeTruthy();
  });

  test('confirming deletes only the selected ids, shows busy state, then exits multi-select', async () => {
    let finish!: (failed: string[]) => void;
    const onDeleteMeals = jest.fn((_ids: string[]) => new Promise<string[]>(resolve => { finish = resolve; }));
    const { ui } = setup({ onDeleteMeals });
    await render(ui());
    await fireEvent(row('12:00'), 'longPress');
    await fireEvent.press(row('12:20'));
    await fireEvent.press(screen.getByRole('button', { name: '删除' }));
    const confirm = () => screen.getByRole('button', { name: '删除 2 条' });
    await fireEvent.press(confirm());
    expect(onDeleteMeals).toHaveBeenCalledWith(['m1', 'm3']);
    expect(confirm().props.accessibilityState.busy).toBe(true);
    await fireEvent.press(confirm());
    expect(onDeleteMeals).toHaveBeenCalledTimes(1);
    await act(async () => finish([]));
    await waitFor(() => expect(screen.queryByText(/已选/)).toBeNull());
  });

  test('partial failure reports the count and keeps only the failed rows selected', async () => {
    const onDeleteMeals = jest.fn(async (_ids: string[]) => ['m2']);
    const { ui } = setup({ onDeleteMeals });
    await render(ui());
    await fireEvent(row('12:00'), 'longPress');
    await fireEvent.press(row('12:10'));
    await fireEvent.press(screen.getByRole('button', { name: '删除' }));
    await fireEvent.press(screen.getByRole('button', { name: '删除 2 条' }));
    await waitFor(() => expect(screen.getByRole('alert').props.children).toBe('有 1 条记录没有删除，已保持选中，可再次删除重试。'));
    expect(screen.getByText('已选 1 条')).toBeTruthy();
    expect(checked('12:10')).toBe(true);
    expect(checked('12:00')).toBe(false);
    expect(screen.queryByText(/删除选中的/)).toBeNull();
  });
});


test('background refresh preserves visible rows and selection', async () => {
  const { ui } = setup();
  const view = await render(ui());
  await fireEvent(row('12:00'), 'longPress');
  await view.rerender(ui(today, meals, true));
  expect(row('12:00')).toBeTruthy();
  expect(row('12:10')).toBeTruthy();
  expect(checked('12:00')).toBe(true);
  expect(screen.queryByText('正在读取记录')).toBeNull();
});
