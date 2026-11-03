import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import type { MealListRow } from '../../src/infrastructure/persistence/mealRepository.ts';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { DashboardMeal } from '../../src/domain/dashboard/dashboard.ts';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { aggregateDashboard } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('../../src/ui/oura/Texture.tsx', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Text } = jest.requireActual('react-native') as typeof import('react-native');
  const actual = jest.requireActual('../../src/ui/oura/Texture.tsx') as typeof import('../../src/ui/oura/Texture.tsx');
  return { ...actual, NumberText: ({ value, children, ...rest }: { value: number; children?: React.ReactNode }) => React.createElement(Text, rest, value, children) };
});
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
const meal: DashboardMeal = {
  id: 'meal-slot', capturedAt: Date.UTC(2026, 10, 3, 0), tzOffset: 480, mealType: null,
  status: 'completed', names: ['米饭'], photoPath: 'photos/test.jpg', photoAvailable: true,
  nutrition: { kcal: 100, low: 90, high: 110, protein: 1, fat: 1, carbs: 20 }, incomplete: false,
};
const record: MealListRow = {
  meal_id: meal.id, client_op_id: 'op', captured_at_utc: meal.capturedAt, local_tz_offset_min: 480,
  meal_type: null, statistics_date: '2026-11-03', meal_status: 'completed', revision: 1,
  photo_id: 'photo', relative_path: 'photos/test.jpg', photo_status: 'local_saved', byte_size: 1,
  job_id: 'job', job_state: 'completed', attempts: 1, next_attempt_at: null,
  last_error_class: null, last_error_message: null, last_http_status: null, model: null, finish_reason: null,
  prompt_tokens: null, completion_tokens: null, total_tokens: null, latency_ms: null, raw_content_excerpt: null,
  result_json: JSON.stringify({ food_items: [], shared_plate_or_portion_ambiguous: false,
    unreliable_image: true, uncertainty_notes: ['不应显示的来源说明'] }),
};
function props(overrides: Partial<ComponentProps<typeof MealResultScreen>> = {}): ComponentProps<typeof MealResultScreen> {
  return { meal, record: null, presentation: 'result', refreshingError: false, hasKey: true, pauseReason: null,
    running: false, photoUri: 'file:///test.jpg', photoCount: 1, consentMatches: true,
    onBack: jest.fn(), onComplete: jest.fn(async () => {}), onRetry: jest.fn(async () => {}), onRetake: jest.fn(),
    onAiKey: jest.fn(), onConfirmDelete: jest.fn(async () => true), onCorrect: jest.fn(async () => {}), ...overrides };
}
test('result defaults from local captured time; selection writes only on complete, back does not write', async () => {
  const p = props();
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.getByRole('button', { name: '早餐' }).props.accessibilityState.selected).toBe(true);
  expect(screen.queryByText('来源与估算依据')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  expect(p.onComplete).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(p.onBack).toHaveBeenCalledTimes(1);
  expect(p.onComplete).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '完成记录' }));
  expect(p.onComplete).toHaveBeenCalledWith('晚餐');
});
test.each(['早餐', '午餐', '晚餐', '加餐'])('existing meal_type %s overrides time', async mealType => {
  await render(<Providers><MealResultScreen {...props({ meal: { ...meal, mealType } })} /></Providers>);
  expect(screen.getByRole('button', { name: mealType }).props.accessibilityState.selected).toBe(true);
});
test('async loaded meal sets default; a failed write stays with selection and allows retry', async () => {
  const onComplete = jest.fn(async () => { throw new Error('disk full'); });
  const p = props({ meal: null, onComplete });
  const view = await render(<Providers><MealResultScreen {...p} /></Providers>);
  await view.rerender(<Providers><MealResultScreen {...p} meal={{ ...meal, mealType: '午餐' }} /></Providers>);
  expect(screen.getByRole('button', { name: '午餐' }).props.accessibilityState.selected).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '完成记录' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('餐次保存失败，请重试。'));
  expect(p.onBack).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '午餐' }).props.accessibilityState.selected).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '完成记录' }));
  expect(onComplete).toHaveBeenCalledTimes(2);
});
test('detail has no slot selector or source row and its primary action only returns', async () => {
  const p = props({ presentation: 'detail' });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  for (const name of ['早餐', '午餐', '晚餐', '加餐', '查看来源与估算依据']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByText('来源与估算依据')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '完成查看' }));
  expect(p.onBack).toHaveBeenCalledTimes(1);
  expect(p.onComplete).not.toHaveBeenCalled();
});
test('retry primary action does not save the chosen slot', async () => {
  const p = props({ meal: { ...meal, status: 'failed_final' }, record: { ...record, job_state: 'failed_final' } });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getByTestId('result-action'));
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  expect(p.onRetry).toHaveBeenCalledTimes(1);
  expect(p.onComplete).not.toHaveBeenCalled();
});
test('records groups by valid mealType and falls back to local time for unknown values', async () => {
  const data = aggregateDashboard('2026-11-03', [{ ...meal, mealType: '晚餐' }], null);
  const p = { date: '2026-11-03', today: '2026-11-03', data, loading: false, error: false, recordDates: [], hasKey: true, keyPaused: false,
    toUri: (path: string) => path, onSelectDate: jest.fn(), onOpenMeal: jest.fn(), onLibrary: jest.fn(), onBack: jest.fn(), onReload: jest.fn() };
  const view = await render(<Providers><RecordsScreen {...p} /></Providers>);
  expect(screen.getByText('晚餐')).toBeTruthy();
  expect(screen.queryByText('早餐')).toBeNull();
  await view.rerender(<Providers><RecordsScreen {...p} data={aggregateDashboard('2026-11-03', [{ ...meal, mealType: 'legacy' }], null)} /></Providers>);
  expect(screen.getByText('早餐')).toBeTruthy();
  expect(screen.queryByText('晚餐')).toBeNull();
});

test.each(['result', 'detail'] as const)('%s never renders uncertainty or source details', async presentation => {
  await render(<Providers><MealResultScreen {...props({ record, presentation })} /></Providers>);
  expect(screen.queryByText('来源与估算依据')).toBeNull();
  expect(screen.queryByText('不应显示的来源说明')).toBeNull();
  expect(screen.queryByText('图片暂不足以支持可靠估算。')).toBeNull();
});
test('record-only defaults use stored timezone and meal_type, falling back for invalid values', async () => {
  const p = props({ meal: null, record: { ...record, meal_type: '晚餐' } });
  const view = await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.getByRole('button', { name: '晚餐' }).props.accessibilityState.selected).toBe(true);
  await view.rerender(<Providers><MealResultScreen {...p} record={{ ...record, meal_type: 'legacy' }} /></Providers>);
  expect(screen.getByRole('button', { name: '早餐' }).props.accessibilityState.selected).toBe(true);
});
