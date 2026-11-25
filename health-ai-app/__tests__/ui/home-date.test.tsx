import { expect, jest, test } from '@jest/globals';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { PlanningState } from '../../src/application/healthPlanning.ts';
import { aggregateDashboard, zeroNutrients } from '../../src/domain/dashboard/dashboard.ts';
import { emptyHealthInput } from '../../src/domain/health/nutritionPlan.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { DatePickerSheet } from '../../src/features/records/DatePickerSheet.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
const today = '2026-11-03';
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

test('home week allows past dates, disables future dates, changes title and returns to today', async () => {
  const onSelectDate = jest.fn();
  const onOpenCalendar = jest.fn();
  function Home() {
    const [date, setDate] = useState(today);
    return <MoonlightHome homeDate={date} today={today} state={{ kind: 'ready', data: aggregateDashboard(date, [], null) }}
      hasKey={false} pauseReason={null} planning={null} toUri={p => p} onRecords={jest.fn()} onOpenMeal={jest.fn()}
      onOpenCalendar={onOpenCalendar} onSelectDate={d => { onSelectDate(d); setDate(d); }} />;
  }
  await render(<Providers><Home /></Providers>);
  expect(screen.getByRole('header', { name: '今天' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '回到今天' })).toBeNull();
  const future = screen.getByRole('button', { name: '11月4日 周三' });
  expect(future.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(future);
  expect(onSelectDate).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '11月2日 周一' }));
  expect(onSelectDate).toHaveBeenLastCalledWith('2026-11-02');
  expect(screen.getByRole('header', { name: '11月2日 周一' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '11月2日 周一' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: '11月3日 周二' }).props.accessibilityState.disabled).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: '打开首页日历' }));
  expect(onOpenCalendar).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: '回到今天' }));
  expect(onSelectDate).toHaveBeenLastCalledWith(today);
  expect(screen.getByRole('header', { name: '今天' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '回到今天' })).toBeNull();
});

test('home week follows a date in an earlier month even while data is loading', async () => {
  await render(<Providers><MoonlightHome homeDate="2026-10-15" today={today} state={{ kind: 'loading' }}
    hasKey={false} pauseReason={null} planning={null} toUri={p => p} onRecords={jest.fn()} onOpenMeal={jest.fn()}
    onOpenCalendar={jest.fn()} onSelectDate={jest.fn()} /></Providers>);
  expect(screen.getByRole('header', { name: '10月15日 周四' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '10月12日 周一' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '10月18日 周日' }).props.accessibilityState.disabled).toBe(false);
  expect(screen.queryByRole('button', { name: '11月3日 周二' })).toBeNull();
});

test('normal date picker uses earliest-use bound and markers, disallows future and confirms past date', async () => {
  const onPick = jest.fn();
  await render(<Providers><DatePickerSheet visible selected={today} today={today} minDate="2026-10-15"
    recordDates={new Set(['2026-10-15'])} onPick={onPick} onClose={jest.fn()} /></Providers>);
  expect(screen.queryByText('餐次')).toBeNull();
  expect(screen.getByRole('button', { name: '下个月' }).props.accessibilityState.disabled).toBe(true);
  const future = screen.getByRole('button', { name: /11月4日/ });
  expect(future.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  expect(screen.getByRole('button', { name: '上个月' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: /10月14日/ }).props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: /10月15日.*有记录/ }));
  await fireEvent.press(screen.getByRole('button', { name: '查看 10月15日' }));
  expect(onPick).toHaveBeenCalledWith('2026-10-15');
});

test('loading and database failure never show missing goal or empty meal copy; failure retries', async () => {
  const onReload = jest.fn();
  const p = { homeDate: today, today, hasKey: false, pauseReason: null, planning: null, toUri: (s: string) => s,
    onRecords: jest.fn(), onOpenMeal: jest.fn(), onOpenCalendar: jest.fn(), onSelectDate: jest.fn(), onReload };
  const result = await render(<Providers><MoonlightHome {...p} state={{ kind: 'loading' }} /></Providers>);
  expect(screen.getByText('正在读取这一天的记录…')).toBeTruthy();
  expect(screen.queryByText('设置并确认营养目标后查看剩余')).toBeNull();
  expect(screen.queryByText('从记录一餐开始')).toBeNull();
  await result.rerender(<Providers><MoonlightHome {...p} state={{ kind: 'error' }} /></Providers>);
  expect(screen.queryByText('从记录一餐开始')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '重新读取' }));
  expect(onReload).toHaveBeenCalledTimes(1);
  await result.rerender(<Providers><MoonlightHome {...p} state={{ kind: 'ready', data: aggregateDashboard(today, [], null) }} /></Providers>);
  expect(screen.getByText('从记录一餐开始')).toBeTruthy();
  expect(screen.getByText('设置并确认营养目标后查看剩余')).toBeTruthy();
});

test('unbounded browsing calendar can go to last month without records', async () => {
  await render(<Providers><DatePickerSheet visible selected={today} today={today} recordDates={new Set()} onPick={jest.fn()} onClose={jest.fn()} /></Providers>);
  expect(screen.getByRole('button', { name: '上个月' })).not.toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  expect(screen.getByRole('header', { name: '2026年10月' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /10月1日/ })).not.toBeDisabled();
});

test('home hides the due review reminder and keeps the warning for a reversed clock', async () => {
  const onOpenHealth = jest.fn();
  const home = (review: PlanningState['review']) => <Providers><MoonlightHome homeDate={today} today={today} state={{ kind: 'ready', data: aggregateDashboard(today, [], null) }}
    hasKey={false} pauseReason={null} planning={{ profile: null, current: null, draft: null, history: [], onboardingSeen: true, review }}
    toUri={p => p} onRecords={jest.fn()} onOpenMeal={jest.fn()} onOpenCalendar={jest.fn()} onSelectDate={jest.fn()} onOpenHealth={onOpenHealth} /></Providers>;
  const result = await render(home({ due: true, clockReversed: false, dueAt: 0 }));
  expect(screen.queryByText('已到28天复核时间 · 请在健康档案中复核')).toBeNull();
  await result.rerender(home({ due: false, clockReversed: true, dueAt: 1 }));
  await fireEvent.press(screen.getByRole('button', { name: '设备时间已回拨 · 请校准时间' }));
  expect(onOpenHealth).toHaveBeenCalledTimes(1);
});

test('home warns about a profile edit only when a newer profile revision is present', async () => {
  const profile = { revision: 2, input: emptyHealthInput(), eligibility: 'eligible', updatedAt: 2 };
  const confirmed = {
    id: 'plan-1', confirmed_at: 1, effective_at: 1, created_at: 1, kcal_target: 2000, protein_g: 100,
    fat_g: 60, carbs_g: 260, method_version: 'test', profile_revision: 1, input_json: null,
    calculation_json: null, version: 1, previous_plan_id: null, confirmation_kind: 'new' as const,
  };
  const onOpenHealth = jest.fn();
  const home = (p: PlanningState['profile'], current: PlanningState['current']) => <Providers><MoonlightHome homeDate={today} today={today}
    state={{ kind: 'ready', data: aggregateDashboard(today, [], null) }} hasKey={false} pauseReason={null}
    planning={{ profile: p, current, draft: null, history: [], onboardingSeen: true, review: null }}
    toUri={path => path} onRecords={jest.fn()} onOpenMeal={jest.fn()} onOpenCalendar={jest.fn()} onSelectDate={jest.fn()} onOpenHealth={onOpenHealth} /></Providers>;
  const name = '档案已修改 · 新目标需确认后生效';
  const result = await render(home(profile, confirmed));
  await fireEvent.press(screen.getByRole('button', { name }));
  expect(onOpenHealth).toHaveBeenCalledTimes(1);
  for (const [p, plan] of [
    [null, confirmed], [profile, { ...confirmed, profile_revision: null }],
    [profile, { ...confirmed, profile_revision: 3 }], [profile, { ...confirmed, profile_revision: 2 }],
  ] as const) {
    await result.rerender(home(p, plan));
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});


test.each([today, '2026-11-02'])('home meal list cleans and counts names while preserving its dot separator on %s', async date => {
  const names = Object.freeze(['麦当劳薯条(左后袋)', '可乐（小杯）', '麦当劳薯条（右前袋）', '麦当劳薯条']);
  const onOpenMeal = jest.fn();
  const data = aggregateDashboard(date, [{
    id: 'named-meal', capturedAt: Date.UTC(2026, 10, 2, 4), tzOffset: 480, mealType: '午餐',
    status: 'completed', names: [...names], photoPath: null, incomplete: false,
    nutrition: { ...zeroNutrients(), kcal: 300, high: 300 },
    recognition: { quality: 'reliable', candidateCount: 4 },
  }], null);
  await render(<Providers><MoonlightHome homeDate={date} today={today} state={{ kind: 'ready', data }}
    hasKey={false} pauseReason={null} planning={null} toUri={p => p} onRecords={jest.fn()} onOpenMeal={onOpenMeal}
    onOpenCalendar={jest.fn()} onSelectDate={jest.fn()} /></Providers>);
  expect(screen.getByText('饮食记录 · 1 条')).toBeTruthy();
  expect(screen.getByText('麦当劳薯条 ×3 · 可乐')).toBeTruthy();
  expect(screen.queryByText(/左后袋|右前袋|小杯/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /查看最近一餐/ }));
  expect(onOpenMeal).toHaveBeenCalledWith('named-meal');
  expect(data.meals[0]!.names).toEqual(names);
});
