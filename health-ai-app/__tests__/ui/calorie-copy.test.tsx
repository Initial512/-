import { expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard, zeroNutrients } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { DietSummary } from '../../src/features/records/DietSummary.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { colors } from '../../src/ui/oura/index.tsx';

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
    nutrition: { ...zeroNutrients(), kcal: 1000 + over, low: 0, high: 2000, protein: 110, fat: 110, carbs: 110 },
  }], target);
}
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
async function renderHome(over: number, date = today, incomplete = false) {
  await render(<Providers><MoonlightHome homeDate={date} today={today} state={{ kind: 'ready', data: dataFor(over, date, incomplete) }}
    hasKey={false} pauseReason={null} planning={null} toUri={p => p} onRecords={jest.fn()} onOpenMeal={jest.fn()}
    onOpenCalendar={jest.fn()} onSelectDate={jest.fn()} /></Providers>);
}

test.each([
  [0.4, 0, '基本达标', '刚好达到目标', colors.text],
  [100, 100, '基本达标', '比目标多 100 kcal，在合理范围内', colors.text],
  [100.4, 100, '多吃了', '今天多吃了 100 kcal，明天清淡点就好', colors.protein],
  [101, 101, '多吃了', '今天多吃了 101 kcal，明天清淡点就好', colors.protein],
  [250.6, 251, '多吃了', '今天多吃了 251 kcal，明天清淡点就好', colors.protein],
] as const)('home calorie difference %s renders gentle copy, rounded number and color', async (over, amount, label, hint, color) => {
  await renderHome(over);
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.getByText(`${amount} kcal`)).toHaveStyle({ color });
  expect(screen.getByText(`${hint}\n参考目标 1000 kcal · 已摄入 ${Math.round(1000 + over)}`)).toBeTruthy();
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
  expect(screen.getByText(`参考目标 1000 kcal · 已摄入 ${1000 + over}`)).toBeTruthy();
  expect(screen.queryByText('基本达标')).toBeNull();
});

test('home incomplete records do not claim excess or basic target achievement', async () => {
  await renderHome(100, today, true);
  expect(screen.getByText('有记录缺少营养估算，暂不计算剩余')).toBeTruthy();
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
  for (const text of screen.getAllByText('超出 10.0g')) expect(text).toHaveStyle({ color: colors.protein });
  const rings = screen.root?.queryAll(node => node.props.strokeOpacity === 0.12 && node.props.strokeWidth === 5);
  expect(rings).toHaveLength(3);
  for (const ring of rings ?? []) expect(ring.props.stroke).toEqual({ type: 0, payload: processColor(colors.protein) });
});
