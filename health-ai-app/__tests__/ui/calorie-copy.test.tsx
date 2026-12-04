import { expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard, zeroNutrients } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { DietSummary } from '../../src/features/records/DietSummary.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { colors } from '../../src/ui/qingshi/index.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('../../src/ui/moonlight/theme.tsx', () => {
  const actual = jest.requireActual<typeof import('../../src/ui/moonlight/theme.tsx')>('../../src/ui/moonlight/theme.tsx');
  return { ...actual, useMoonlight: () => ({ ...actual.useMoonlight(), reduceMotion: true }) };
});
const today = '2026-11-03';
const target = { kcal: 1000, protein: 100, fat: 100, carbs: 100, methodVersion: 'test' };
function dataFor(over: number, date = today, incomplete = false) {
  return aggregateDashboard(date, [{
    id: 'meal', capturedAt: Date.UTC(2026, 10, 3, 4), tzOffset: 480, mealType: '午餐',
    status: 'completed', names: [], photoPath: null, incomplete,
    nutrition: { ...zeroNutrients(), kcal: 1000 + over, low: 0, high: Math.max(2000, 1000 + over), protein: 110, fat: 110, carbs: 110 },
  }], target);
}
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
async function renderHome(over: number, date = today, incomplete = false, data = dataFor(over, date, incomplete)) {
  await render(<Providers><MoonlightHome homeDate={date} today={today} state={{ kind: 'ready', data }}
    hasKey={false} pauseReason={null} planning={null} toUri={p => p} onRecords={jest.fn()} onOpenMeal={jest.fn()}
    onOpenCalendar={jest.fn()} onSelectDate={jest.fn()} /></Providers>);
}

test.each([
  [0.4, 0, '基本达标', '刚好达到目标', colors.text],
  [100, 100, '基本达标', '比目标多 100 kcal，在合理范围内', colors.text],
  [100.4, 100, '多吃了', '今天多吃了 100 kcal，明天清淡点就好', colors.warn],
  [101, 101, '多吃了', '今天多吃了 101 kcal，明天清淡点就好', colors.warn],
  [250.6, 251, '多吃了', '今天多吃了 251 kcal，明天清淡点就好', colors.warn],
] as const)('home calorie difference %s renders gentle copy, rounded number and color', async (over, amount, label, hint, color) => {
  await renderHome(over);
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.getByText(`${amount} kcal`)).toHaveStyle({ color });
  expect(screen.getByText(hint)).toBeTruthy();
  expect(screen.getByText('参考目标 1000 kcal')).toBeTruthy();
  expect(screen.getByText(`已摄入 ${Math.round(1000 + over)} kcal`)).toBeTruthy();
  expect(screen.getByLabelText(`已摄入目标热量的 ${Math.round((1000 + over) / 10)}%`)).toBeTruthy();
  expect(screen.queryByText('已超出')).toBeNull();
});

test('home historical excess uses historical reassurance', async () => {
  await renderHome(250.6, '2026-11-02');
  expect(screen.getByText('多吃了')).toBeTruthy();
  expect(screen.getByText(/这天多吃了 251 kcal，偶尔一次没关系/)).toBeTruthy();
  expect(screen.queryByText(/明天清淡/)).toBeNull();
});

test.each([0, -20])('home non-excess difference %s keeps original display', async over => {
  await renderHome(over);
  expect(screen.getByText('还可以吃')).toBeTruthy();
  expect(screen.getByText(`${Math.abs(over)} kcal`)).toHaveStyle({ color: colors.text });
  expect(screen.getByText('参考目标 1000 kcal')).toBeTruthy();
  expect(screen.getByText(`已摄入 ${1000 + over} kcal`)).toBeTruthy();
  expect(screen.queryByText('基本达标')).toBeNull();
});

test('home calorie totals and excess display without digit grouping', async () => {
  await renderHome(1220);
  expect(screen.getByText('已摄入 2220 kcal')).toBeTruthy();
  expect(screen.getByText('参考目标 1000 kcal')).toBeTruthy();
  expect(screen.getByText('1220 kcal')).toBeTruthy();
  expect(screen.getByText('今日各餐').parent?.parent).toHaveTextContent(/2220 kcal/);
});

test('diet calorie total displays without digit grouping', async () => {
  await render(<Providers><DietSummary data={dataFor(1220)} hour={12} /></Providers>);
  expect(screen.getByText('2220 kcal')).toBeTruthy();
  expect(screen.getByText('参考目标 1000 kcal')).toBeTruthy();
});

test('home incomplete records do not claim excess or basic target achievement', async () => {
  await renderHome(100, today, true);
  expect(screen.getByText('有记录缺少营养估算，暂不计算剩余')).toBeTruthy();
  expect(screen.queryByLabelText(/已摄入目标热量的/)).toBeNull();
  const tracks = screen.getAllByLabelText(/进度暂无/);
  expect(tracks).toHaveLength(3);
  for (const track of tracks) expect(track.children).toHaveLength(0);
  expect(screen.root!.queryAll(node => node.props.strokeWidth === 5 && node.props.stroke?.type === 1)).toHaveLength(0);
  expect(screen.queryByText('基本达标')).toBeNull();
  expect(screen.queryByText('多吃了')).toBeNull();
});

test.each([
  [0.4, 12, '刚好达到目标'],
  [100, null, '比目标多 100 kcal，在合理范围内'],
  [250.6, 0, '今天多吃了 251 kcal，明天清淡点就好'],
  [250.6, null, '这天多吃了 251 kcal，偶尔一次没关系'],
] as const)('diet summary uses existing hour prop for difference %s at hour %s', async (over, hour, hint) => {
  await render(<Providers><DietSummary data={dataFor(over)} hour={hour} /></Providers>);
  expect(screen.getByText(hint)).toBeTruthy();
  for (const text of screen.getAllByText('超出 10.0g')) expect(text).toHaveStyle({ color: colors.error });
  const rings = screen.root?.queryAll(node => node.props.strokeOpacity === 0.12 && node.props.strokeWidth === 3);
  expect(rings).toHaveLength(3);
  for (const ring of rings ?? []) expect(ring.props.stroke).toEqual({ type: 0, payload: processColor(colors.error) });
});


function expectMacroRingColors(expected: string[]) {
  const tracks = screen.root!.queryAll(node => node.props.strokeOpacity === 0.12 && node.props.strokeWidth === 3);
  const arcs = screen.root!.queryAll(node => node.props.strokeWidth === 3 && node.props.stroke?.type === 1);
  expect(tracks).toHaveLength(3);
  expect(arcs).toHaveLength(3);
  tracks.forEach((track, i) => expect(track.props.stroke).toEqual({ type: 0, payload: processColor(expected[i]!) }));
  // Check each rendered progress arc's referenced gradient, not only its faint track.
  arcs.forEach((arc, i) => {
    const gradient = screen.root!.queryAll(node => node.props.name === arc.props.stroke.brushRef && Array.isArray(node.props.gradient));
    expect(gradient).toHaveLength(1);
    const rgb = (processColor(expected[i]!) as number) & 0x00ffffff;
    expect(gradient[0]!.props.gradient[1] & 0x00ffffff).toBe(rgb);
    expect(gradient[0]!.props.gradient[3] & 0x00ffffff).toBe(rgb);
  });
}

test('home macro bars show individual target progress in the three nutrient colors', async () => {
  const data = dataFor(-100);
  data.total = { ...data.total!, carbs: 80, fat: 45, protein: 110 };
  await renderHome(-100, today, false, data);
  expect(screen.root!.queryAll(node => node.props.strokeWidth === 5)).toHaveLength(0);
  const expected = [
    ['碳水已摄入目标的 80%', colors.carbs, '80%'],
    ['脂肪已摄入目标的 45%', colors.fat, '45%'],
    ['蛋白质已超过目标', colors.protein, '100%'],
  ] as const;
  for (const [label, color, width] of expected) {
    const track = screen.getByLabelText(label);
    expect(track.children).toHaveLength(1);
    expect(track.children[0]).toHaveStyle({ backgroundColor: color, width });
  }
  expect(screen.getByText('剩余 20.0 g')).toBeTruthy();
  expect(screen.getByText('剩余 55.0 g')).toBeTruthy();
  expect(screen.getByText('超出 10.0 g')).toHaveStyle({ color: colors.warn });
});

test.each(['carbs', 'fat', 'protein'] as const)('only the exceeded %s macro ring turns error; others keep their color and equality is not excess', async key => {
  const data = dataFor(-100);
  data.total = { ...data.total!, carbs: 90, fat: 100, protein: 80, [key]: 100.01 };
  const result = await render(<Providers><DietSummary data={data} hour={12} /></Providers>);
  const keys = ['carbs', 'fat', 'protein'] as const;
  expectMacroRingColors(keys.map(k => k === key ? colors.error : colors[k]));
  expect(screen.getByText('超出 <0.1g')).toHaveStyle({ color: colors.error });
  // Reuse the same rendered component to check the color resets at the target.
  await result.rerender(<Providers><DietSummary data={{ ...data, total: { ...data.total!, [key]: 100 } }} hour={12} /></Providers>);
  expectMacroRingColors(keys.map(k => colors[k]));
});
