import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard, zeroNutrients } from '../../src/domain/dashboard/dashboard.ts';
import { DietSummary } from '../../src/features/records/DietSummary.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { recognitionSteps } from '../../src/features/meals/MealResultScreen.tsx';
import { Sheet, shouldDismissSheet } from '../../src/ui/moonlight/Sheet.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { SegmentedControl, useToastQueue, TOAST_LIMIT } from '../../src/ui/oura/premium/index.ts';
import { NumberText } from '../../src/ui/oura/Texture.tsx';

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

test('热量超出时显示趋势胶囊，没超出不显示', async () => {
  const over = await render(<Providers><DietSummary data={dayData(1250)} hour={12} /></Providers>);
  expect(screen.getByLabelText('热量超出 250 kcal')).toBeTruthy();
  await over.rerender(<Providers><DietSummary data={dayData(800)} hour={12} /></Providers>);
  expect(screen.queryByLabelText(/^热量超出/)).toBeNull();
});

test('识别进度只按任务状态走：排队 → 识别', () => {
  expect(recognitionSteps('queued').map(s => s.state)).toEqual(['done', 'active', 'pending', 'pending']);
  expect(recognitionSteps('retry_wait')[1]).toMatchObject({ state: 'active', note: '稍后重试' });
  expect(recognitionSteps('processing').map(s => s.state)).toEqual(['done', 'done', 'active', 'pending']);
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

test('轻提示：最多 3 条，新的在前，同样文案不重复', async () => {
  const { result } = await renderHook(() => useToastQueue());
  await act(() => { for (const m of ['a', 'b', 'c', 'd']) result.current.show(m); });
  expect(result.current.toasts.map(t => t.message)).toEqual(['d', 'c', 'b']);
  expect(result.current.toasts).toHaveLength(TOAST_LIMIT);
  await act(() => { result.current.show('b'); });
  expect(result.current.toasts.map(t => t.message)).toEqual(['b', 'd', 'c']);
  await act(() => { result.current.expire(result.current.toasts[0]!.id); });
  expect(result.current.toasts.map(t => t.message)).toEqual(['d', 'c']);
});
