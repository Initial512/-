import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, Animated, Dimensions, PanResponder, StyleSheet, type GestureResponderEvent } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DatePickerSheet } from '../../src/features/records/DatePickerSheet.tsx';
import { earliestUseDate } from '../../src/features/records/albumBackfill.ts';
import { computeStatisticsDate } from '../../src/domain/time/statisticsDate.ts';
import { SHEET_TRANSITION_MS } from '../../src/ui/moonlight/Sheet.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
const original = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-11-04T04:00:00Z'));
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  Dimensions.set(original);
});

/** 底部两按钮：同高同圆角；主按钮比「回到今天」宽，放得下完整日期。 */
function expectCalendarFooter(buttons: ReturnType<typeof screen.getAllByRole>) {
  const [secondary, primary] = buttons.map(b => StyleSheet.flatten(b.props.style));
  for (const style of [secondary!, primary!]) expect(style).toMatchObject({ minWidth: 0, height: 52, minHeight: 52 });
  expect(secondary!.borderRadius).toBe(primary!.borderRadius);
  expect(secondary!.flex).toBe(1);
  expect(primary!.flex as number).toBeGreaterThan(secondary!.flex as number);
}

async function openCalendar(recordDates = ['2026-10-15'], width = 390) {
  const today = computeStatisticsDate(Date.now(), 480);
  const onConfirm = jest.fn();
  const size = { width, height: 844, scale: 1, fontScale: 1 };
  Dimensions.set({ window: size, screen: size });
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width, height: 844 }, insets: { top: 24, bottom: 24, left: 0, right: 0 } }}>
    <MoonlightProvider><DatePickerSheet visible selected={today} today={today} recordDates={new Set(recordDates)}
      onClose={jest.fn()} onPick={jest.fn()} backfill={{ minDate: earliestUseDate(recordDates, today), onConfirm }} /></MoonlightProvider>
  </SafeAreaProvider>);
  return onConfirm;
}

test.each([320, 390, 412])('calendar has seven equal columns and aligned November weekdays at %s dp', async width => {
  await openCalendar(undefined, width);
  const header = screen.getByTestId('date-picker-weekdays');
  expect(header.children).toHaveLength(7);
  expect(within(header).getAllByText(/^[一二三四五六日]$/).map(node => node.props.children)).toEqual(['一', '二', '三', '四', '五', '六', '日']);
  const rows = screen.getAllByTestId(/^date-picker-week-\d+$/);
  expect(rows).toHaveLength(6);
  for (const row of [header, ...rows]) {
    expect(StyleSheet.flatten(row.props.style)).toEqual({ flexDirection: 'row' });
    expect(row.children).toHaveLength(7);
    for (const cell of row.children) {
      if (typeof cell === 'string') throw new Error('Expected a calendar cell');
      expect(StyleSheet.flatten(cell.props.style)).toMatchObject({ flex: 1, minWidth: 0, alignItems: 'center' });
      expect(StyleSheet.flatten(cell.props.style).width).toBeUndefined();
    }
  }
  expect(rows[0]!.children[6]).toBe(screen.getByRole('button', { name: '11月1日 周日' }));
  expect(rows[1]!.children[2]).toBe(screen.getByRole('button', { name: '11月4日 周三，今天' }));
  expect(within(rows[5]!).getAllByRole('button')).toHaveLength(1);
});

test('past dates and previous month are selectable within the existing lower bound; future dates are disabled', async () => {
  const onConfirm = await openCalendar();
  for (const day of [1, 2, 3, 4]) {
    const button = screen.getByRole('button', { name: new RegExp(`^11月${day}日`) });
    expect(button).not.toBeDisabled();
    await fireEvent.press(button);
    expect(button.props.accessibilityState.selected).toBe(true);
  }
  const future = screen.getByRole('button', { name: /^11月5日/ });
  expect(future).toBeDisabled();
  await fireEvent.press(future);
  expect(screen.getByRole('button', { name: /^11月4日/ }).props.accessibilityState.selected).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  expect(screen.getByRole('button', { name: /^10月14日/ })).toBeDisabled();
  const earliest = screen.getByRole('button', { name: /^10月15日/ });
  expect(earliest).not.toBeDisabled();
  await fireEvent.press(earliest);
  await fireEvent.press(screen.getByRole('button', { name: '确认补记 10月15日' }));
  expect(onConfirm).toHaveBeenLastCalledWith('2026-10-15', '午餐');
  await fireEvent.press(screen.getByRole('button', { name: '回到今天' }));
  expect(screen.getByRole('button', { name: /^11月4日/ }).props.accessibilityState.selected).toBe(true);
});

test.each([{ dates: [] }, { dates: ['2026-11-04'] }])('lower bound stays November 4 when records are $dates', async ({ dates: recordDates }) => {
  await openCalendar(recordDates);
  for (const day of [1, 2, 3]) expect(screen.getByRole('button', { name: new RegExp(`^11月${day}日`) })).toBeDisabled();
  expect(screen.getByRole('button', { name: /^11月4日/ })).not.toBeDisabled();
  expect(screen.getByRole('button', { name: '上个月' })).toBeDisabled();
});

test('footer uses aligned bounded single-line buttons and sheet hides scroll indicators', async () => {
  await openCalendar(undefined, 320);
  const actions = screen.getByTestId('date-picker-actions');
  expect(StyleSheet.flatten(actions.props.style)).toEqual({ flexDirection: 'row', gap: 12 });
  const buttons = within(actions).getAllByRole('button');
  expect(buttons).toHaveLength(2);
  expectCalendarFooter(buttons);
  for (const button of buttons) {
    const text = within(button).getByText(button.props.accessibilityLabel);
    expect(text.props.numberOfLines).toBe(1);
    expect(text.props.ellipsizeMode).toBe('tail');
  }
  const scroll = screen.getByTestId('sheet-scroll-content');
  expect(scroll.props.showsVerticalScrollIndicator).toBe(false);
  expect(scroll.props.alwaysBounceVertical).toBe(false);
});

// Home "选择日期" sheet (App.tsx homeCalendar) renders the same DatePickerSheet without backfill/minDate.
async function openHomeCalendar(width = 390) {
  const today = computeStatisticsDate(Date.now(), 480);
  const onPick = jest.fn();
  const size = { width, height: 844, scale: 1, fontScale: 1 };
  Dimensions.set({ window: size, screen: size });
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width, height: 844 }, insets: { top: 24, bottom: 24, left: 0, right: 0 } }}>
    <MoonlightProvider><DatePickerSheet visible selected={today} today={today} recordDates={new Set(['2026-10-20'])}
      onClose={jest.fn()} onPick={onPick} /></MoonlightProvider>
  </SafeAreaProvider>);
  return onPick;
}

test.each([320, 390, 412])('home date picker has seven columns with aligned weekdays at %s dp', async width => {
  await openHomeCalendar(width);
  expect(screen.getByText('选择日期')).toBeTruthy();
  const header = screen.getByTestId('date-picker-weekdays');
  expect(header.children).toHaveLength(7);
  const rows = screen.getAllByTestId(/^date-picker-week-\d+$/);
  for (const row of [header, ...rows]) {
    expect(StyleSheet.flatten(row.props.style)).toEqual({ flexDirection: 'row' });
    expect(row.children).toHaveLength(7);
  }
  expect(rows[0]!.children[6]).toBe(screen.getByRole('button', { name: '11月1日 周日' }));
  expect(rows[1]!.children[2]).toBe(screen.getByRole('button', { name: '11月4日 周三，今天' }));
});

test('home date picker keeps past dates selectable, future disabled, and aligned footer buttons', async () => {
  const onPick = await openHomeCalendar(320);
  for (const day of [1, 2, 3]) expect(screen.getByRole('button', { name: new RegExp(`^11月${day}日`) })).not.toBeDisabled();
  expect(screen.getByRole('button', { name: /^11月5日/ })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
  const past = screen.getByRole('button', { name: /^10月3日/ });
  expect(past).not.toBeDisabled();
  await fireEvent.press(past);
  await fireEvent.press(screen.getByRole('button', { name: '查看 10月3日' }));
  expect(onPick).toHaveBeenLastCalledWith('2026-10-03');
  const actions = screen.getByTestId('date-picker-actions');
  const buttons = within(actions).getAllByRole('button');
  expect(buttons.map(b => b.props.accessibilityLabel)).toEqual(['回到今天', '查看 10月3日']);
  expectCalendarFooter(buttons);
});

test('date picker bottom sheet uses vertical slide without scale, animates exit before unmounting, supports backdrop/back close, and resets on reopen', async () => {
  const today = computeStatisticsDate(Date.now(), 480);
  const onConfirm = jest.fn();
  let setOpen!: (next: boolean) => void;
  function ControlledPicker() {
    const [visible, update] = useState(false);
    setOpen = update;
    return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, bottom: 24, left: 0, right: 0 } }}>
      <MoonlightProvider>
        <DatePickerSheet visible={visible} resetOnOpen selected={today} today={today} recordDates={new Set(['2026-10-15'])}
          onClose={() => update(false)} onPick={jest.fn()} backfill={{ minDate: '2026-10-15', onConfirm }} />
      </MoonlightProvider>
    </SafeAreaProvider>;
  }
  await render(<ControlledPicker />);
  expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull();

  await act(async () => { setOpen(true); });
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  const modal = screen.getByTestId('sheet-modal');
  expect(modal.props.animationType).toBe('none');
  expect(screen.getByTestId('sheet-backdrop')).toBeTruthy();
  expect(screen.getByTestId('sheet-drag-handle')).toBeTruthy();

  const panelStyle = StyleSheet.flatten(screen.getByTestId('sheet-panel').props.style);
  expect(panelStyle).toMatchObject({ borderTopLeftRadius: 28, borderTopRightRadius: 28, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 });
  expect(panelStyle.transform).toHaveLength(1);
  expect(Object.keys((panelStyle.transform as Record<string, unknown>[])[0]!)).toEqual(['translateY']);

  // Change selection & slot, then close via external backdrop press.
  await fireEvent.press(screen.getByRole('button', { name: /^11月2日/ }));
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭补记日期与餐次' })[0]!);
  // Immediately hidden from accessibility, while panel remains mounted for exit slide animation.
  expect(screen.queryByText('补记日期与餐次')).toBeNull();
  expect(screen.getByTestId('sheet-panel', { includeHiddenElements: true })).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull();

  // Close during entry and reopen during exit. The old exit must not unmount the new picker.
  await act(async () => { setOpen(true); });
  await act(async () => { jest.advanceTimersByTime(64); });
  await fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');
  await act(async () => { jest.advanceTimersByTime(64); });
  await act(async () => { setOpen(true); });

  // Reopen resets date & meal slot, and system back closes it.
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  expect(screen.getByRole('button', { name: /^11月4日/ }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: '午餐' }).props.accessibilityState.selected).toBe(true);
  await fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');
  expect(screen.queryByText('补记日期与餐次')).toBeNull();
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull();
  expect(onConfirm).not.toHaveBeenCalled();
});

test('enabling reduce motion during calendar entry immediately settles the panel and backdrop', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const subscribe = jest.spyOn(AccessibilityInfo, 'addEventListener');
  const timing = Animated.timing;
  jest.spyOn(Animated, 'timing').mockImplementation((value, config) => timing(value, { ...config, useNativeDriver: false }));
  const today = computeStatisticsDate(Date.now(), 480);
  const picker = (visible: boolean) => <SafeAreaProvider initialMetrics={{
    frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, bottom: 24, left: 0, right: 0 },
  }}>
    <MoonlightProvider><DatePickerSheet visible={visible} selected={today} today={today}
      recordDates={new Set()} onPick={jest.fn()} onClose={jest.fn()} /></MoonlightProvider>
  </SafeAreaProvider>;
  const view = await render(picker(false));
  const onMotionChange = subscribe.mock.calls.find(([event]) => event === 'reduceMotionChanged')?.[1] as (enabled: boolean) => void;
  await view.rerender(picker(true));

  const style = (testID: string) => {
    const node = screen.getByTestId(testID);
    return { ...StyleSheet.flatten(node.props.style), ...node.props.jestAnimatedStyle?.value };
  };
  const translateY = () => style('sheet-panel').transform[0].translateY;
  const opacity = () => style('sheet-backdrop').opacity;
  const travel = translateY();
  await act(async () => { jest.advanceTimersByTime(64); });
  expect(opacity()).toBeGreaterThan(0);
  expect(opacity()).toBeLessThan(1);
  expect(translateY()).toBeCloseTo(travel * (1 - opacity()));
  await act(async () => { onMotionChange(true); });
  expect(translateY()).toBe(0);
  expect(opacity()).toBe(1);
  await view.rerender(picker(false));
  expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull();
});

test.each([false, true])('calendar drag closes once when reduce motion changes during dismissal: %s', async reduceMotionChanges => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const subscribe = jest.spyOn(AccessibilityInfo, 'addEventListener');
  const pan = jest.spyOn(PanResponder, 'create');
  const onClose = jest.fn();
  const today = computeStatisticsDate(Date.now(), 480);
  function DragPicker() {
    const [visible, setVisible] = useState(true);
    return <SafeAreaProvider initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, bottom: 24, left: 0, right: 0 },
    }}>
      <MoonlightProvider><DatePickerSheet visible={visible} selected={today} today={today} recordDates={new Set()}
        onPick={jest.fn()} onClose={() => { onClose(); setVisible(false); }} /></MoonlightProvider>
    </SafeAreaProvider>;
  }
  await render(<DragPicker />);
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  const handlers = pan.mock.lastCall![0];
  const onMotionChange = subscribe.mock.calls.find(([event]) => event === 'reduceMotionChanged')?.[1] as (enabled: boolean) => void;
  const event = {} as GestureResponderEvent;
  const drag = { stateID: 1, x0: 0, y0: 0, dx: 0, dy: 140, moveX: 0, moveY: 140,
    vx: 0, vy: 0, numberActiveTouches: 1, _accountsForMovesUpTo: 0 };
  await act(async () => {
    handlers.onPanResponderGrant!(event, drag);
    handlers.onPanResponderMove!(event, drag);
    handlers.onPanResponderRelease!(event, drag);
  });
  expect(onClose).not.toHaveBeenCalled();
  if (reduceMotionChanges) {
    await act(async () => { onMotionChange(true); });
    expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull();
  }
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull();
});
