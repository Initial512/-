import { expect, jest, test } from '@jest/globals';
import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { DatePickerSheet } from '../../src/features/records/DatePickerSheet.tsx';
import { selectableMinDate } from '../../src/features/records/albumBackfill.ts';
import { colors } from '../../src/ui/qingshi/index.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
const today = '2026-11-04';
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
const color = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).color as string;
/** 底部两按钮：同高同圆角、不换行；主按钮比「回到今天」宽，放得下完整日期。 */
function expectCalendarFooter(buttons: ReturnType<typeof screen.getAllByRole>) {
  const [secondary, primary] = buttons.map(b => StyleSheet.flatten(b.props.style));
  for (const style of [secondary!, primary!]) expect(style).toMatchObject({ minWidth: 0, height: 52, minHeight: 52 });
  expect(secondary!.borderRadius).toBe(primary!.borderRadius);
  expect(secondary!.flex).toBe(1);
  expect(primary!.flex as number).toBeGreaterThan(secondary!.flex as number);
}
const dayButton = (re: RegExp) => screen.getByRole('button', { name: re });
/** 日历 sheet 选中日：墨色实心圆、无描边，数字白色 700。 */
function expectSelected(date: string, ink: string) {
  const circle = StyleSheet.flatten(screen.getByTestId(`date-picker-circle-${date}`).props.style);
  expect(circle.backgroundColor).toBe(ink);
  expect(circle.borderWidth).toBeUndefined();
  expect(StyleSheet.flatten(screen.getByTestId(`date-picker-day-${date}`).props.style)).toMatchObject({ color: '#FFFFFF', fontWeight: '700' });
}

/* ---------- DatePickerSheet ---------- */

test('home view calendar: recorded day ink, empty past day muted but tappable, future disabled grey', async () => {
  const onPick = jest.fn();
  await render(<Providers><DatePickerSheet visible selected={today} today={today} recordDates={new Set(['2026-11-02'])}
    onClose={jest.fn()} onPick={onPick} /></Providers>);
  const ink = color('date-picker-day-2026-11-02');
  // 无记录的过去日期用次文字色（≥4.5:1），未来日期用不可用灰；三档互不相同，且不再靠透明度压暗。
  expect(color('date-picker-day-2026-11-03')).toBe(colors.muted);
  expect(color('date-picker-day-2026-11-05')).toBe(colors.disabled);
  expect(new Set([ink, colors.muted, colors.disabled]).size).toBe(3);
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-circle-2026-11-05').props.style).opacity).toBeUndefined();
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-circle-2026-11-03').props.style).opacity).toBeUndefined();
  expect(dayButton(/^11月5日/)).toBeDisabled();
  // 选中日（今天 11-04，无记录）墨色实心圆 + 白字，不变灰；不再是空心描边圈
  expectSelected('2026-11-04', ink);
  expect(dayButton(/^11月4日/).props.accessibilityState.selected).toBe(true);
  const empty = dayButton(/^11月3日/);
  expect(empty).not.toBeDisabled();
  await fireEvent.press(empty);
  // 选中的无记录日 11-03 改为实心圆白字；11-04 恢复无记录灰，并以蓝色描边圈标出今天
  expectSelected('2026-11-03', ink);
  expect(color('date-picker-day-2026-11-04')).toBe(colors.muted);
  const todayCircle = StyleSheet.flatten(screen.getByTestId('date-picker-circle-2026-11-04').props.style);
  expect(todayCircle).toMatchObject({ borderWidth: 1.5, borderColor: colors.blue });
  expect(todayCircle.backgroundColor).toBeUndefined();
  expect(dayButton(/^11月4日 周三，今天$/).props.accessibilityState.selected).toBe(false);
  await fireEvent.press(dayButton(/^11月2日/));
  expectSelected('2026-11-02', ink);
  // 有记录的选中日：实心圆下方仍有同色同位的记录点
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-dot-2026-11-02').props.style)).toMatchObject({ backgroundColor: colors.blue, bottom: 0 });
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-dot-2026-11-03').props.style).backgroundColor).toBe('transparent');
  expect(dayButton(/^11月2日.*有记录$/).props.accessibilityState.selected).toBe(true);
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
  expect(color('date-picker-day-2026-11-05')).toBe(colors.disabled);
  expect(StyleSheet.flatten(screen.getByTestId('date-picker-circle-2026-11-05').props.style).opacity).toBeUndefined();
  expectSelected('2026-11-04', ink);
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  expect(color('date-picker-day-2026-10-28')).toBe(ink);
  expect(color('date-picker-day-2026-10-27')).toBe(colors.disabled);
});

test('edit date: 7-day floor after clear data, seven columns, aligned footer buttons, confirm says 确认修改', async () => {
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
  expectCalendarFooter(actions);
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

test('week strip colours by records: recorded ink, empty past muted, future disabled grey; selected is ink on white', async () => {
  await render(<Providers><Home recordDates={['2026-11-02']} initial="2026-11-03" /></Providers>);
  const label = (day: string) => within(screen.getByTestId(`home-week-day-${day}`).parent!).getByText(/^周/);
  expect(color('home-week-day-2026-11-02')).toBe(colors.text);
  expect(StyleSheet.flatten(label('2026-11-02').props.style).color).toBe(colors.text);
  // 选中的 11-03 虽无记录，数字和星期都是黑字
  expect(color('home-week-day-2026-11-03')).toBe(colors.text);
  expect(StyleSheet.flatten(label('2026-11-03').props.style).color).toBe(colors.text);
  // 未选中、无记录的过去日期保持灰色
  expect(color('home-week-day-2026-11-04')).toBe(colors.muted);
  expect(StyleSheet.flatten(label('2026-11-04').props.style).color).toBe(colors.muted);
  // 未来日期用不可用灰区分，不再叠透明度；选中与未选中同宽，选中只换底。
  expect(color('home-week-day-2026-11-06')).toBe(colors.disabled);
  const future = screen.getByRole('button', { name: '11月6日 周五' });
  expect(future).toBeDisabled();
  expect(StyleSheet.flatten(future.props.style).opacity).toBeUndefined();
  expect(StyleSheet.flatten(future.props.style).width).toBe(StyleSheet.flatten(screen.getByRole('button', { name: '11月3日 周二' }).props.style).width);
  const recorded = screen.getByRole('button', { name: '11月2日 周一，有记录' });
  expect(recorded).not.toBeDisabled();
  const selected = screen.getByRole('button', { name: '11月3日 周二' });
  expect(selected.props.accessibilityState.selected).toBe(true);
  expect(StyleSheet.flatten(selected.props.style).backgroundColor).toBe('#FFFFFF');
  expect(screen.getByRole('button', { name: '11月4日 周三' })).not.toBeDisabled();
  // 改选有记录的 11-02：仍是黑字白底；11-03 退回无记录灰
  await fireEvent.press(recorded);
  expect(color('home-week-day-2026-11-02')).toBe(colors.text);
  expect(StyleSheet.flatten(screen.getByRole('button', { name: '11月2日 周一，有记录' }).props.style).backgroundColor).toBe('#FFFFFF');
  expect(color('home-week-day-2026-11-03')).toBe(colors.muted);
  expect(StyleSheet.flatten(label('2026-11-03').props.style).color).toBe(colors.muted);
  // 相邻页对读屏隐藏
  expect(screen.queryByRole('button', { name: '11月1日 周日' })).toBeNull();
});

test('week strip pages back to last week only, never earlier and never past the current week', async () => {
  const onSelect = jest.fn();
  await render(<Providers><Home recordDates={['2026-10-27']} onSelect={onSelect} /></Providers>);
  const strip = () => screen.getByTestId('home-week-strip');
  const offsetX = () => (strip().props.contentOffset as { x: number }).x;
  expect(strip().props.horizontal).toBe(true);
  expect(strip().props.pagingEnabled).toBe(true);
  const width = StyleSheet.flatten(screen.getByTestId('home-week-2026-11-02').props.style).width as number;
  const pageTo = (page: number) => fireEvent(strip(), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: width * page, y: 0 } } });
  // 本周：只有上一周 + 本周，没有下一周；本周在第 2 页
  expect(screen.getByTestId('home-week-2026-10-26', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.queryByTestId('home-week-2026-11-09', { includeHiddenElements: true })).toBeNull();
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
  expect(offsetX()).toBe(width);
  // 本周不能往后滑
  await pageTo(5);
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
  expect(screen.queryByTestId('home-week-2026-11-09', { includeHiddenElements: true })).toBeNull();
  // 本周可以滑到上一周
  await pageTo(0);
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，10月26日 周一至11月1日 周日');
  // 上一周是最早一页：没有 10-19 那一周，上一周在第 1 页
  expect(screen.queryByTestId('home-week-2026-10-19', { includeHiddenElements: true })).toBeNull();
  expect(screen.getByTestId('home-week-2026-11-02', { includeHiddenElements: true })).toBeTruthy();
  expect(offsetX()).toBe(0);
  expect(color('home-week-day-2026-10-27')).toBe(colors.text);
  expect(color('home-week-day-2026-10-28')).toBe(colors.muted);
  // 在上一周不能再往更早滑
  await pageTo(0);
  await pageTo(-3);
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，10月26日 周一至11月1日 周日');
  expect(screen.queryByTestId('home-week-2026-10-19', { includeHiddenElements: true })).toBeNull();
  // 在上一周选中无记录的 10-28：黑字白底，周条停留在上一周
  await fireEvent.press(screen.getByRole('button', { name: '10月28日 周三' }));
  expect(onSelect).toHaveBeenLastCalledWith('2026-10-28');
  expect(color('home-week-day-2026-10-28')).toBe(colors.text);
  expect(StyleSheet.flatten(screen.getByRole('button', { name: '10月28日 周三' }).props.style).backgroundColor).toBe('#FFFFFF');
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，10月26日 周一至11月1日 周日');
  await pageTo(0);
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，10月26日 周一至11月1日 周日');
  // 往后滑回本周，之后仍不能越过本周
  await pageTo(1);
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
  await pageTo(2);
  expect(strip().props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
  expect(screen.queryByTestId('home-week-2026-11-09', { includeHiddenElements: true })).toBeNull();
});

test('week strip follows the selected date when it moves to another week', async () => {
  await render(<Providers><Home recordDates={[]} initial="2026-10-15" /></Providers>);
  expect(screen.getByTestId('home-week-strip').props.accessibilityLabel).toBe('选择查看日期，10月12日 周一至10月18日 周日');
  await fireEvent.press(screen.getByRole('button', { name: '回到今天' }));
  expect(screen.getByTestId('home-week-strip').props.accessibilityLabel).toBe('选择查看日期，11月2日 周一至11月8日 周日');
});

test('week strip uses a sliding white selection pill after layout and updates selected dates immediately on rapid taps', async () => {
  const onSelect = jest.fn();
  await render(<Providers><Home recordDates={['2026-11-02']} initial="2026-11-04" onSelect={onSelect} /></Providers>);
  const buttons = within(screen.getByTestId('home-week-2026-11-02')).getAllByRole('button');
  expect(buttons).toHaveLength(7);
  // 原生布局也会测量禁用的未来日期，fireEvent 会跳过禁用按钮的处理器。
  await act(() => {
    buttons.forEach((button, index) => button.props.onLayout({ nativeEvent: { layout: { x: index * 50, y: 0, width: 44, height: 64 } } }));
  });
  const pill = screen.getByTestId('home-week-pill', { includeHiddenElements: true });
  expect(StyleSheet.flatten(pill.props.style)).toMatchObject({ backgroundColor: '#FFFFFF', width: 44, height: 64 });
  expect(StyleSheet.flatten(screen.getByRole('button', { name: '11月4日 周三' }).props.style).backgroundColor).toBeUndefined();
  expect(color('home-week-day-2026-11-04')).toBe(colors.muted);
  expect(color('home-week-day-2026-11-02')).toBe(colors.text);

  await fireEvent.press(screen.getByRole('button', { name: '11月2日 周一，有记录' }));
  await fireEvent.press(screen.getByRole('button', { name: '11月4日 周三' }));
  await fireEvent.press(screen.getByRole('button', { name: '11月3日 周二' }));
  expect(onSelect.mock.calls.map(([d]) => d)).toEqual(['2026-11-02', '2026-11-04', '2026-11-03']);
  expect(screen.getByRole('button', { name: '11月3日 周二' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('header', { name: '11月3日 周二' })).toBeTruthy();
  expect(screen.getByTestId('home-week-pill', { includeHiddenElements: true })).toBeTruthy();
});
