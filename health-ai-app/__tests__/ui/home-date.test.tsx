import { expect, jest, test } from '@jest/globals';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { DatePickerSheet } from '../../src/features/records/RecordsScreen.tsx';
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
