import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard, zeroNutrients } from '../../src/domain/dashboard/dashboard.ts';
import { DietSummary } from '../../src/features/records/DietSummary.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { Sheet, shouldDismissSheet } from '../../src/ui/moonlight/Sheet.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import * as premium from '../../src/ui/qingshi/premium/index.ts';
import { SegmentedControl } from '../../src/ui/qingshi/premium/index.ts';
import { NumberText } from '../../src/ui/qingshi/Texture.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-haptics', () => ({ selectionAsync: () => Promise.resolve(), impactAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../../src/ui/moonlight/theme.tsx', () => {
  const actual = jest.requireActual<typeof import('../../src/ui/moonlight/theme.tsx')>('../../src/ui/moonlight/theme.tsx');
  return { ...actual, useMoonlight: () => ({ ...actual.useMoonlight(), reduceMotion: true }) };
});

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

const today = '2026-11-05';
const target = { kcal: 1000, protein: 100, fat: 100, carbs: 100, methodVersion: 'test' };
const dayData = (kcal: number) => aggregateDashboard(today, [{
  id: 'meal', capturedAt: Date.UTC(2026, 10, 5, 4), tzOffset: 480, mealType: '午餐', status: 'completed', names: [], photoPath: null, incomplete: false,
  nutrition: { ...zeroNutrients(), kcal, low: 0, high: 2000, protein: 50, fat: 50, carbs: 50 },
}], target);

test('滚动数字：值变化后停在新值，不回到 0', async () => {
  function Counter() {
    const [value, setValue] = useState(120);
    return <><NumberText testID="n" value={value} /><Text onPress={() => setValue(480)}>加</Text></>;
  }
  await render(<Providers><Counter /></Providers>);
  expect(screen.getByTestId('n')).toHaveTextContent('120');
  await fireEvent.press(screen.getByText('加'));
  expect(screen.getByTestId('n')).toHaveTextContent('480');
});

test('分段切换：点另一段才回调，选中态跟着值走', async () => {
  const onChange = jest.fn();
  await render(<Providers><SegmentedControl value="all" onChange={onChange} options={[{ key: 'all', label: '全部' }, { key: 'pending', label: '待处理 2' }]} /></Providers>);
  expect(screen.getByRole('button', { name: '全部' })).toBeSelected();
  await fireEvent.press(screen.getByRole('button', { name: '全部' }));
  expect(onChange).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '待处理 2' }));
  expect(onChange).toHaveBeenCalledWith('pending');
});

test('饮食页日期行：前一天可点，今天不能往后', async () => {
  const onSelectDate = jest.fn();
  const base = { today, data: dayData(500), loading: false, error: false, recordDates: [today], hasKey: true, keyPaused: false,
    toUri: (p: string) => p, onSelectDate, onOpenMeal: jest.fn(), onLibrary: jest.fn(), onBack: jest.fn(), onReload: jest.fn() };
  const view = await render(<Providers><RecordsScreen {...base} date={today} /></Providers>);
  expect(screen.getByRole('button', { name: '后一天' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: '前一天' }));
  expect(onSelectDate).toHaveBeenCalledWith('2026-11-04');
  await view.rerender(<Providers><RecordsScreen {...base} date="2026-11-03" /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '后一天' }));
  expect(onSelectDate).toHaveBeenLastCalledWith('2026-11-04');
});

test('饮食页读取中显示占位，读屏仍能读到「正在读取记录」', async () => {
  await render(<Providers><RecordsScreen date={today} today={today} data={null} loading error={false} recordDates={[]} hasKey keyPaused={false}
    toUri={(p) => p} onSelectDate={jest.fn()} onOpenMeal={jest.fn()} onLibrary={jest.fn()} onBack={jest.fn()} onReload={jest.fn()} /></Providers>);
  expect(screen.getByLabelText('正在读取记录')).toBeTruthy();
});

test('饮食页只切换本地筛选时也更新跨 18:00 的小结', async () => {
  const clock = jest.spyOn(Date.prototype, 'getHours').mockReturnValue(17);
  try {
    await render(<Providers><RecordsScreen date={today} today={today} summaryHour={17} data={dayData(500)} loading={false}
      error={false} recordDates={[today]} hasKey keyPaused={false} toUri={path => path}
      onSelectDate={jest.fn()} onOpenMeal={jest.fn()} onLibrary={jest.fn()} onBack={jest.fn()} onReload={jest.fn()} /></Providers>);
    expect(screen.getByText(/晚餐可搭配/)).toBeTruthy();
    clock.mockReturnValue(18);
    await fireEvent.press(screen.getByRole('button', { name: /^待处理/ }));
    expect(screen.getByText(/下一餐可搭配/)).toBeTruthy();
  } finally {
    clock.mockRestore();
  }
});

test('热量超出时显示趋势胶囊，没超出不显示', async () => {
  const over = await render(<Providers><DietSummary data={dayData(1250)} hour={12} /></Providers>);
  expect(screen.getByLabelText('热量超出 250 kcal')).toBeTruthy();
  await over.rerender(<Providers><DietSummary data={dayData(800)} hour={12} /></Providers>);
  expect(screen.queryByLabelText(/^热量超出/)).toBeNull();
});

test('饮食汇总卡供能环：线宽 9，分段之间留 3 的间隙；只有一种宏量时画满整圈', async () => {
  const view = await render(<Providers><DietSummary data={dayData(800)} hour={12} /></Providers>);
  // 读屏标签不变：碳水 200 / 脂肪 450 / 蛋白质 200 kcal
  expect(screen.getByLabelText('宏量营养素供能占比，碳水 24%，脂肪 53%，蛋白质 24%')).toBeTruthy();
  const ringNodes = () => screen.root!.queryAll(node => node.props.strokeWidth === 9 && node.props.r === 27);
  const track = ringNodes().filter(node => node.props.strokeOpacity === 0.12);
  const arcs = () => ringNodes().filter(node => node.props.strokeOpacity !== 0.12);
  expect(track).toHaveLength(1);
  expect(arcs()).toHaveLength(3);
  // 旧的 6 宽环已不存在（宏量小环 strokeWidth 5 不受影响）
  expect(screen.root!.queryAll(node => node.props.strokeWidth === 6 && node.props.r === 27)).toHaveLength(0);
  const C = 2 * Math.PI * 27;
  const lengths = [200, 450, 200].map(e => e / 850 * C);
  // 每段在自己的份额内居中：起点后移 (9 + 3) / 2 = 6
  const offsets = arcs().map(arc => Number(arc.props.strokeDashoffset));
  expect(offsets[0]).toBeCloseTo(-6);
  expect(offsets[1]).toBeCloseTo(-(lengths[0]! + 6));
  expect(offsets[2]).toBeCloseTo(-(lengths[0]! + lengths[1]! + 6));
  const only = dayData(800);
  only.total = { ...only.total!, carbs: 0, protein: 0, fat: 50 };
  await view.rerender(<Providers><DietSummary data={only} hour={12} /></Providers>);
  expect(arcs()).toHaveLength(1);
  expect(Number(arcs()[0]!.props.strokeDashoffset)).toBeCloseTo(0);
});

test('底部弹层：拖够远或甩得快才关闭', async () => {
  expect(shouldDismissSheet(120, 0)).toBe(true);
  expect(shouldDismissSheet(40, 1.2)).toBe(true);
  expect(shouldDismissSheet(40, 0.2)).toBe(false);
  expect(shouldDismissSheet(10, 2)).toBe(false);
  await render(<Providers><Sheet visible title="选择日期" onClose={jest.fn()}><Text>内容</Text></Sheet></Providers>);
  expect(screen.getByTestId('sheet-drag-handle')).toBeTruthy();
  expect(screen.getByTestId('sheet-scroll-content')).toBeTruthy();
});

test('识别等待点阵：3×3 九个点，不进读屏', async () => {
  await render(<Providers><premium.ThinkingWave /></Providers>);
  const wave = screen.getByTestId('thinking-wave', { includeHiddenElements: true });
  expect(wave.props.accessible).toBe(false);
  expect(wave.children).toHaveLength(9);
});

test('底部轻提示已移除：premium 不再导出任何 toast 组件或队列', () => {
  for (const name of Object.keys(premium)) expect(name).not.toMatch(/toast|snackbar/i);
});

test('AI 光球的小动作：两个动作之间至少隔一次眨眼，同一个动作不连做，打瞌睡和其他动作一样随机出现', () => {
  const { AI_ACTS, nextAiAct } = jest.requireActual<typeof import('../../src/ui/moonlight/AiOrb.tsx')>('../../src/ui/moonlight/AiOrb.tsx');
  const rolls = (...values: number[]) => () => values.shift() ?? 0;
  for (const act of AI_ACTS) expect(nextAiAct(act, undefined, () => 0.9)).toBe('blink');
  expect(nextAiAct('blink', undefined, rolls(0.2))).toBe('blink');
  expect(nextAiAct('blink', undefined, rolls(0.45))).toBe('doubleBlink');
  for (const act of AI_ACTS) for (const pick of [0, 0.3, 0.6, 0.99]) {
    const next = nextAiAct('blink', act, rolls(0.9, pick));
    expect(AI_ACTS).toContain(next);
    expect(next).not.toBe(act);
  }
  expect(nextAiAct('doubleBlink', undefined, rolls(0.9, 0.99))).toBe('doze');
});
