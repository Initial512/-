import { expect, jest, test } from '@jest/globals';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { DatePickerSheet } from '../../src/features/records/RecordsScreen.tsx';
import { selectableMinDate } from '../../src/features/records/albumBackfill.ts';
import { colors } from '../../src/ui/oura/index.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
const today = '2026-11-04';
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
const color = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).color as string;
const dayButton = (re: RegExp) => screen.getByRole('button', { name: re });

/* ---------- DatePickerSheet ---------- */

test('home view calendar: recorded day ink, empty past day grey but tappable, future lighter and disabled', async () => {
  const onPick = jest.fn();
  await render(<Providers><DatePickerSheet visible selected={today} today={today} recordDates={new Set(['2026-11-02'])}
    onClose={jest.fn()} onPick={onPick} /></Providers>);
  const ink = color('date-picker-day-2026-11-02');
  expect(color('date-picker-day-2026-11-03')).toBe('#9AA4B2');
  expect(color('date-picker-day-2026-11-05')).toBe('#B5BFCD');
  expect(new Set([ink, '#9AA4B2', '#B5BFCD']).size).toBe(3);
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-circle-2026-11-05').props.style).opacity).toBe(0.45);
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-circle-2026-11-03').props.style).opacity).toBeUndefined();
  expect(dayButton(/^11月5日/)).toBeDisabled();
  const empty = dayButton(/^11月3日/);
  expect(empty).not.toBeDisabled();
  await fireEvent.press(empty);
  await fireEvent.press(screen.getByRole('button', { name: '查看 11月3日' }));
  expect(onPick).toHaveBeenCalledWith('2026-11-03');
});

test.each([
  ['backfill', { backfill: { minDate: '2026-10-28', onConfirm: jest.fn() } }],
  ['edit date', { minDate: '2026-10-28', confirmPrefix: '确认修改' }],
] as const)('%s calendar only distinguishes selectable from disabled, not records', async (_name, extra) => {
  await render(<Providers><DatePickerSheet visible selected={today} today={today} recordDates={new Set(['2026-11-02'])}
    onClose={jest.fn()} onPick={jest.fn()} {...extra} /></Providers>);
  const ink = color('date-picker-day-2026-11-02');
  expect(color('date-picker-day-2026-11-03')).toBe(ink);
  expect(color('date-picker-day-2026-11-05')).toBe('#B5BFCD');
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-circle-2026-11-05').props.style).opacity).toBeUndefined();
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  expect(color('date-picker-day-2026-10-28')).toBe(ink);
  expect(color('date-picker-day-2026-10-27')).toBe('#B5BFCD');
});

test('edit date: 7-day floor after clear data, seven columns, equal buttons, confirm says 确认修改', async () => {
  const onPick = jest.fn();
  const minDate = selectableMinDate({ sourceTimestamps: [], recordDates: [], today, tzOffsetMin: 480 });
  expect(minDate).toBe('2026-10-28');
  await render(<Providers><DatePickerSheet visible selected="2026-11-03" today={today} minDate={minDate} confirmPrefix="确认修改"
    recordDates={new Set(['2026-11-03'])} onClose={jest.fn()} onPick={onPick} /></Providers>);
  for (const row of [screen.getByTestId('date-picker-weekdays'), ...screen.getAllByTestId(/^date-picker-week-\d+$/)]) expect(row.children).toHaveLength(7);
  for (const day of [1, 2, 3, 4]) expect(dayButton(new RegExp(`^11月${day}日`))).not.toBeDisabled();
  expect(dayButton(/^11月5日/)).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  expect(dayButton(/^10月28日/)).not.toBeDisabled();
  expect(dayButton(/^10月27日/)).toBeDisabled();
  await fireEvent.press(dayButton(/^10月28日/));
  const actions = within(screen.getByTestId('date-picker-actions')).getAllByRole('button');
  expect(actions.map(b => b.props.accessibilityLabel)).toEqual(['回到今天', '确认修改 10月28日']);
  for (const button of actions) expect(StyleSheet.flatten(button.props.style)).toMatchObject({ flex: 1, minWidth: 0, height: 56, minHeight: 56 });
  expect(screen.queryByRole('button', { name: /^查看/ })).toBeNull();
  await fireEvent.press(actions[1]!);
  expect(onPick).toHaveBeenCalledWith('2026-10-28');
});

test('backfill: an earlier nutrition plan extends the lower bound beyond the 7-day floor', async () => {
  const planCreated = Date.UTC(2026, 8, 20, 2); // 2026-09-20 10:00 东八区
  const minDate = selectableMinDate({ sourceTimestamps: [null, planCreated], recordDates: ['2026-11-01'], today, tzOffsetMin: 480 });
  expect(minDate).toBe('2026-09-20');
  const onConfirm = jest.fn();
  await render(<Providers><DatePickerSheet visible selected={today} today={today} recordDates={new Set(['2026-11-01'])}
    onClose={jest.fn()} onPick={jest.fn()} backfill={{ minDate, onConfirm }} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  expect(screen.getByRole('button', { name: '上个月' })).toBeDisabled();
  expect(dayButton(/^9月19日/)).toBeDisabled();
  await fireEvent.press(dayButton(/^9月20日/));
  await fireEvent.press(screen.getByRole('button', { name: '确认补记 9月20日' }));
  expect(onConfirm).toHaveBeenCalledWith('2026-09-20', '午餐');
});

/* ---------- 首页周条 ---------- */

function Home({ recordDates, initial = today, onSelect = jest.fn() }: { recordDates: string[]; initial?: string; onSelect?: (d: string) => void }) {
  const [date, setDate] = useState(initial);
  return <MoonlightHome homeDate={date} today={today} recordDates={recordDates} state={{ kind: 'ready', data: aggregateDashboard(date, [], null) }}
    hasKey={false} pauseReason={null} planning={null} toUri={p => p} onRecords={jest.fn()} onOpenMeal={jest.fn()}
    onOpenCalendar={jest.fn()} onSelectDate={d => { onSelect(d); setDate(d); }} />;
}

test('week strip colours by records: recorded ink, empty past grey, future grey and disabled; selected keeps white', async () => {
  await render(<Providers><Home recordDates={['2026-11-02']} initial="2026-11-03" /></Providers>);
  const label = (day: string) => within(screen.getByTestId(`home-week-day-${day}`).parent!).getByText(/^周/);
  expect(color('home-week-day-2026-11-02')).toBe(colors.text);
  expect(StyleSheet.flatten(label('2026-11-02').props.style).color).toBe(colors.text);
  // 0 kcal / 无记录的过去日期（包括选中的 11-03）保持灰色
  expect(color('home-week-day-2026-11-03')).toBe('#9AA4B2');
  expect(color('home-week-day-2026-11-04')).toBe('#9AA4B2');
  expect(StyleSheet.flatten(label('2026-11-03').props.style).color).toBe(colors.muted);
  expect(color('home-week-day-2026-11-06')).toBe('#9AA4B2');
  const future = screen.getByRole('button', { name: '11月6日 周五' });
  expect(future).toBeDisabled();
  expect(StyleSheet.flatten(future.props.style).opacity).toBe(0.6);
  const recorded = screen.getByRole('button', { name: '11月2日 周一，有记录' });
  expect(recorded).not.toBeDisabled();
  const selected = screen.getByRole('button', { name: '11月3日 周二' });
  expect(selected.props.accessibilityState.selected).toBe(true);
  expect(StyleSheet.flatten(selected.props.style).backgroundColor).toBe('#FFFFFF');
  expect(screen.getByRole('button', { name: '11月4日 周三' })).not.toBeDisabled();
  // 相邻页对读屏隐藏
  expect(screen.queryByRole('button', { name: '11月1日 周日' })).toBeNull();
});

test('week strip pages one week at a time into earlier weeks but never past the current week', async () => {
  const onSelect = jest.fn();
  await render(<Providers><Home recordDates={['2026-10-27']} onSelect={onSelect} /></Providers>);
  const strip = screen.getByTestId('home-week-strip');
  expect(strip.props.horizontal).toBe(true);
  expect(strip.props.pagingEnabled).toBe(true);
  const width = StyleSheet.flatten(screen.getByTestId('home-week-2026-11-02').props.style).width as number;
  // 本周是最后一页：只有上一周 + 本周，没有下一周
  expect(screen.getByTestId('home-week-2026-10-26', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.queryByTestId('home-week-2026-11-09', { includeHiddenElements: true })).toBeNull();
  expect(strip.props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
  // 往后滑（停在最后一页）不变
  await fireEvent(strip, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: width * 5, y: 0 } } });
  expect(strip.props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
  // 滑到前一周
  await fireEvent(strip, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  expect(screen.getByTestId('home-week-strip').props.accessibilityLabel).toBe('选择查看日期，10月26日 周一至11月1日 周日');
  expect(screen.getByTestId('home-week-2026-10-19', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByTestId('home-week-2026-11-02', { includeHiddenElements: true })).toBeTruthy();
  expect(color('home-week-day-2026-10-27')).toBe(colors.text);
  expect(color('home-week-day-2026-10-28')).toBe('#9AA4B2');
  await fireEvent.press(screen.getByRole('button', { name: '10月27日 周二，有记录' }));
  expect(onSelect).toHaveBeenLastCalledWith('2026-10-27');
  // 继续往更早滑
  await fireEvent(screen.getByTestId('home-week-strip'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  expect(screen.getByTestId('home-week-strip').props.accessibilityLabel).toBe('选择查看日期，10月19日 周一至10月25日 周日');
  // 再往后滑回到 10-26 那一周，再滑回本周
  await fireEvent(screen.getByTestId('home-week-strip'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: width * 2, y: 0 } } });
  await fireEvent(screen.getByTestId('home-week-strip'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: width * 2, y: 0 } } });
  expect(screen.getByTestId('home-week-strip').props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
  expect(screen.queryByTestId('home-week-2026-11-09', { includeHiddenElements: true })).toBeNull();
});

test('week strip follows the selected date when it moves to another week', async () => {
  await render(<Providers><Home recordDates={[]} initial="2026-10-15" /></Providers>);
  expect(screen.getByTestId('home-week-strip').props.accessibilityLabel).toBe('选择查看日期，10月12日 周一至10月18日 周日');
  await fireEvent.press(screen.getByRole('button', { name: '回到今天' }));
  expect(screen.getByTestId('home-week-strip').props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
});
