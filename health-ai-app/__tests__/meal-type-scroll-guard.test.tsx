import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { MealTypeChips, type MealType } from '../src/features/meals/MealTypeChips.tsx';
import { useScrollTapGuard } from '../src/features/meals/scrollTapGuard.ts';
import { MoonlightHome } from '../src/features/dashboard/MoonlightHome.tsx';
import { MoonlightProvider } from '../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);

let clock = 10_000;
const now = () => clock;

function Harness() {
  const [slot, setSlot] = useState<MealType>('加餐');
  const tap = useScrollTapGuard(now);
  return <MoonlightProvider><ScrollView testID="page" {...tap.scrollProps}>
    <MealTypeChips value={slot} onChange={setSlot} scrollGuard={tap.guard} now={now} />
  </ScrollView></MoonlightProvider>;
}

const touch = (x: number, y: number, lx = 20, ly = 20) => ({ nativeEvent: { pageX: x, pageY: y, locationX: lx, locationY: ly } });
const selected = (name: string) => screen.getByRole('button', { name }).props.accessibilityState?.selected;

async function tapChip(name: string, from: ReturnType<typeof touch>, to: ReturnType<typeof touch>) {
  const chip = screen.getByRole('button', { name });
  await fireEvent(chip, 'pressIn', from);
  await fireEvent(chip, 'press', to);
}

test('滚动中、惯性刚停或按下后滑开，落在「晚餐」上的触摸都不改变餐次；静止点按才改变', async () => {
  clock = 10_000;
  await render(<Harness />);
  expect(selected('加餐')).toBe(true);
  const page = screen.getByTestId('page');

  // 1) 拖动页面时手指落在晚餐上
  await fireEvent(page, 'scrollBeginDrag');
  await tapChip('晚餐', touch(100, 500), touch(100, 500));
  expect(selected('加餐')).toBe(true);

  // 2) 惯性滚动中按下（Android 上这一下会停住滚动），随后惯性结束
  await fireEvent(page, 'scrollEndDrag'); await fireEvent(page, 'momentumScrollBegin');
  const chip = screen.getByRole('button', { name: '晚餐' });
  await fireEvent(chip, 'pressIn', touch(100, 500));
  clock += 30;
  await fireEvent(page, 'momentumScrollEnd');
  await fireEvent(chip, 'press', touch(100, 500));
  expect(selected('加餐')).toBe(true);

  // 3) 滚动刚停 100ms 内按下
  clock += 100;
  await tapChip('晚餐', touch(100, 500), touch(100, 500));
  expect(selected('加餐')).toBe(true);

  // 4) 页面静止，但按下后手指滑开 / 内容在指下移动
  clock += 1_000;
  await tapChip('晚餐', touch(100, 500), touch(100, 470));
  await tapChip('晚餐', touch(100, 500, 20, 20), touch(100, 500, 20, 45));
  expect(selected('加餐')).toBe(true);

  // 5) 页面静止时原地点按：生效
  await tapChip('晚餐', touch(100, 500), touch(103, 504, 23, 24));
  expect(selected('晚餐')).toBe(true);
  expect(selected('加餐')).toBe(false);
});

test('没有按下坐标的点按（无障碍、程序化）仍可切换', async () => {
  const onChange = jest.fn();
  await render(<MoonlightProvider><MealTypeChips value="午餐" onChange={onChange} /></MoonlightProvider>);
  await fireEvent.press(screen.getByRole('button', { name: '早餐' }));
  expect(onChange).toHaveBeenCalledWith('早餐');
});

const homeProps = {
  state: { kind: 'loading' } as const, hasKey: null, pauseReason: null, onRecords: () => {}, onOpenMeal: () => {},
  toUri: (x: string) => x, planning: null, onSelectDate: () => {}, onOpenCalendar: () => {},
};

test('首页全部记录按钮保留当日记录数和原有跳转', async () => {
  const onRecords = jest.fn();
  const date = '2026-11-27';
  await render(<MoonlightProvider><MoonlightHome {...homeProps} homeDate={date} today={date} onRecords={onRecords}
    state={{ kind: 'ready', data: { statisticsDate: date, meals: [], total: null, target: null, remaining: null, incompleteCount: 0 } }} />
  </MoonlightProvider>);
  expect(screen.getByRole('header', { name: '饮食记录 · 0 条' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '全部记录，今日共 0 条' }));
  expect(onRecords).toHaveBeenCalledTimes(1);
});

test('首页凌晨 0–4 点仍显示前一统计日，并说明日界；白天或浏览历史日期时不显示', async () => {
  const view = await render(<MoonlightProvider><MoonlightHome {...homeProps} managed homeDate="2026-11-18" today="2026-11-18" beforeDayCutoff /></MoonlightProvider>);
  expect(screen.getByTestId('home-day-cutoff-note')).toBeTruthy();
  expect(screen.getByText('凌晨 4 点前的记录仍算在这一天')).toBeTruthy();
  await view.rerender(<MoonlightProvider><MoonlightHome {...homeProps} managed homeDate="2026-11-19" today="2026-11-19" /></MoonlightProvider>);
  expect(screen.queryByTestId('home-day-cutoff-note')).toBeNull();
  await view.rerender(<MoonlightProvider><MoonlightHome {...homeProps} managed homeDate="2026-11-15" today="2026-11-18" beforeDayCutoff /></MoonlightProvider>);
  expect(screen.queryByTestId('home-day-cutoff-note')).toBeNull();
});
