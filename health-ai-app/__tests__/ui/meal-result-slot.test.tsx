import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { ComponentProps } from 'react';
import * as mealRepository from '../../src/infrastructure/persistence/mealRepository.ts';
import * as jobRunner from '../../src/application/jobRunner.ts';
import { MealEditDeletedError } from '../../src/domain/meals/mealEditError.ts';
import { MealDateEditError } from '../../src/domain/time/mealDateEdit.ts';
import type { MealListRow } from '../../src/infrastructure/persistence/mealRepository.ts';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { DashboardMeal } from '../../src/domain/dashboard/dashboard.ts';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { aggregateDashboard } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

const authorizeJobs = jest.spyOn(mealRepository, 'authorizeJobs');
const queueMealCorrection = jest.spyOn(mealRepository, 'queueMealCorrection');
const runPendingJobs = jest.spyOn(jobRunner, 'runPendingJobs');

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('../../src/ui/qingshi/Texture.tsx', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Text } = jest.requireActual('react-native') as typeof import('react-native');
  const actual = jest.requireActual('../../src/ui/qingshi/Texture.tsx') as typeof import('../../src/ui/qingshi/Texture.tsx');
  return { ...actual, NumberText: ({ value, children, ...rest }: { value: number; children?: React.ReactNode }) => React.createElement(Text, rest, value, children) };
});
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 44, left: 0, right: 0, bottom: 34 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}
const meal: DashboardMeal = {
  id: 'meal-slot', capturedAt: Date.UTC(2026, 10, 3, 0), tzOffset: 480, mealType: null,
  status: 'completed', names: ['米饭'], photoPath: 'photos/test.jpg', photoAvailable: true,
  nutrition: { kcal: 100, low: 90, high: 110, protein: 1, fat: 1, carbs: 20 }, incomplete: false,
};
const record: MealListRow = {
  meal_id: meal.id, captured_at_utc: meal.capturedAt, local_tz_offset_min: 480,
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
test.each(['result', 'detail'] as const)('%s lays out the large calorie value separately from its prefix', async presentation => {
  const p = props({ presentation, meal: { ...meal, nutrition: { ...meal.nutrition!, kcal: 360 } } });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  const readout = screen.getByRole('header', { name: '约 360' });
  expect(readout.type).toBe('View');
  expect(within(readout).getByText('360').parent).toBe(readout);
  expect(within(readout).getByText(/^约\s*$/).parent).toBe(readout);
});
test.each(['result', 'detail'] as const)('%s shows clean meal title below calories without legacy food list', async presentation => {
  const names = ['麦当劳薯条（大份）', '可乐(小杯)', '麦当劳薯条', '麦当劳薯条(小份)', '麦当劳薯条（中份）'];
  const snapshot = JSON.stringify(names.map(display_name => ({ display_name, kcal: 100 })));
  const p = props({ presentation, meal: { ...meal, names }, record: { ...record, snapshot_foods_json: snapshot } });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.getByTestId('meal-main-title')).toHaveTextContent('麦当劳薯条 ×4、可乐');
  expect(screen.queryByRole('header', { name: '食物列表' })).toBeNull();
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();
  expect(screen.queryByText('麦当劳薯条（大份）')).toBeNull();
  expect(p.meal?.names).toEqual(names);
  expect(p.record?.snapshot_foods_json).toBe(snapshot);
});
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
test('detail primary action appends a photo without completing or returning', async () => {
  const onAppend = jest.fn();
  const p = props({ presentation: 'detail', onAppend });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  for (const name of ['早餐', '午餐', '晚餐', '加餐', '查看来源与估算依据']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByText('来源与估算依据')).toBeNull();
  expect(screen.queryByRole('button', { name: '完成查看' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '添加照片' }));
  await fireEvent.press(screen.getByRole('button', { name: '拍照添加' }));
  expect(onAppend).toHaveBeenCalledWith('camera');
  expect(p.onBack).not.toHaveBeenCalled();
  expect(p.onComplete).not.toHaveBeenCalled();
});
test('retry primary action does not save the chosen slot', async () => {
  const p = props({ meal: { ...meal, status: 'failed_final' }, record: { ...record, job_state: 'failed_final' } });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getByTestId('result-action'));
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
  // 识别出食物后才显示餐次芯片；这里给一份快照，只测默认选中逻辑。
  const withFoods = { ...record, meal_type: '晚餐', snapshot_foods_json: JSON.stringify([{ display_name: '米饭', kcal: 100 }]) };
  const p = props({ meal: null, record: withFoods });
  const view = await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.getByRole('button', { name: '晚餐' }).props.accessibilityState.selected).toBe(true);
  await view.rerender(<Providers><MealResultScreen {...p} record={{ ...withFoods, meal_type: 'legacy' }} /></Providers>);
  expect(screen.getByRole('button', { name: '早餐' }).props.accessibilityState.selected).toBe(true);
});

function editProps(overrides: Partial<NonNullable<ComponentProps<typeof MealResultScreen>['edit']>> = {}) {
  return { today: '2026-11-04', minDate: '2026-11-01', recordDates: ['2026-11-03'],
    saveDate: jest.fn(async (_date: string) => {}), saveType: jest.fn(async (_slot: string) => {}),
    refresh: jest.fn(async () => {}), ...overrides };
}
async function openEdit(name: '修改日期' | '修改餐次') {
  await fireEvent.press(screen.getByRole('button', { name: '餐食更多操作' }));
  expect(screen.getByRole('button', { name: '修改日期' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '修改餐次' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name }));
  await waitFor(() => expect(screen.getByRole('header', { name: name === '修改日期' ? '选择日期' : '修改餐次' })).toBeTruthy());
}
function expectNoRecognition(p: ReturnType<typeof props>) {
  expect(authorizeJobs).not.toHaveBeenCalled();
  expect(queueMealCorrection).not.toHaveBeenCalled();
  expect(runPendingJobs).not.toHaveBeenCalled();
  expect(p.onComplete).not.toHaveBeenCalled();
  expect(p.onRetry).not.toHaveBeenCalled();
  expect(p.onCorrect).not.toHaveBeenCalled();
  expect(p.onBack).not.toHaveBeenCalled();
}
test('detail defaults collapsed; menu exposes editors; cancelling changes neither date nor type', async () => {
  const edit = editProps(); const p = props({ presentation: 'detail', record, edit });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.queryByRole('button', { name: '早餐' })).toBeNull();
  await openEdit('修改餐次');
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭修改餐次' })[0]!);
  await openEdit('修改日期');
  await fireEvent.press(screen.getByRole('button', { name: /^11月2日/ }));
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭选择日期' })[0]!);
  expect(edit.saveDate).not.toHaveBeenCalled(); expect(edit.saveType).not.toHaveBeenCalled();
  expectNoRecognition(p);
});
test('detail type save failure retains choice; success refreshes and stays in detail', async () => {
  const saveType = jest.fn(async (_slot: string) => {}).mockRejectedValueOnce(new Error('disk'));
  const edit = editProps({ saveType }); const p = props({ presentation: 'detail', record, edit });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await openEdit('修改餐次');
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getByRole('button', { name: '保存餐次' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('餐次保存失败，请重试。'));
  expect(screen.getByRole('button', { name: '晚餐' }).props.accessibilityState.selected).toBe(true);
  expect(edit.refresh).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '保存餐次' }));
  await waitFor(() => expect(screen.queryByRole('header', { name: '修改餐次' })).toBeNull());
  expect(saveType).toHaveBeenLastCalledWith('晚餐'); expect(edit.refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('header', { name: '餐食详情' })).toBeTruthy(); expectNoRecognition(p);
});
test('date range is disabled; same statistics day closes without a write', async () => {
  const edit = editProps(); const p = props({ presentation: 'detail', record, edit });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await openEdit('修改日期');
  expect(screen.getByRole('button', { name: /11月5日/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: '上个月' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: '确认修改 11月3日' }));
  expect(edit.saveDate).not.toHaveBeenCalled(); expect(edit.refresh).not.toHaveBeenCalled();
  expect(screen.queryByRole('header', { name: '选择日期' })).toBeNull(); expectNoRecognition(p);
});
test.each([
  [new Error('disk'), '日期保存失败，请重试。'],
  [new MealEditDeletedError(), '记录已删除，无法保存。'],
  [new MealDateEditError('future_time', '这一餐原来的时间 08:00 还没到，暂时不能改到这一天'), '这一餐原来的时间 08:00 还没到，暂时不能改到这一天'],
])('date failure keeps picked day and offers retry: %s', async (error, message) => {
  const saveDate = jest.fn(async (_date: string) => {}).mockRejectedValueOnce(error);
  const edit = editProps({ saveDate }); const p = props({ presentation: 'detail', record, edit });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await openEdit('修改日期');
  await fireEvent.press(screen.getByRole('button', { name: /^11月2日/ }));
  await fireEvent.press(screen.getByRole('button', { name: '确认修改 11月2日' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(message));
  await fireEvent.press(screen.getByRole('button', { name: '返回修改' }));
  expect(screen.getByRole('button', { name: /^11月2日/ }).props.accessibilityState.selected).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '确认修改 11月2日' }));
  await waitFor(() => expect(screen.queryByRole('header', { name: '选择日期' })).toBeNull());
  expect(saveDate).toHaveBeenLastCalledWith('2026-11-02'); expect(edit.refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('header', { name: '餐食详情' })).toBeTruthy(); expectNoRecognition(p);
});
test.each(['修改日期', '修改餐次'] as const)('%s prevents duplicate submits and retries only refresh after committing', async name => {
  let resolve!: () => void;
  const pending = new Promise<void>(r => { resolve = r; });
  const refresh = jest.fn(async () => {}).mockRejectedValueOnce(new Error('read'));
  const saveDate = jest.fn(() => pending); const saveType = jest.fn(() => pending);
  const edit = editProps({ refresh, saveDate, saveType }); const p = props({ presentation: 'detail', record, edit });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await openEdit(name);
  if (name === '修改日期') await fireEvent.press(screen.getByRole('button', { name: /^11月2日/ }));
  const button = screen.getByRole('button', { name: name === '修改日期' ? '确认修改 11月2日' : '保存餐次' });
  await fireEvent.press(button); await fireEvent.press(button);
  const save = name === '修改日期' ? saveDate : saveType;
  expect(save).toHaveBeenCalledTimes(1);
  resolve();
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('已保存，刷新失败，请重试'));
  await fireEvent.press(screen.getByRole('button', { name: '重试刷新' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '重试刷新' })).toBeNull());
  expect(save).toHaveBeenCalledTimes(1); expect(refresh).toHaveBeenCalledTimes(2); expectNoRecognition(p);
});
test('deleted record type failure is recognizable', async () => {
  const edit = editProps({ saveType: jest.fn(async () => { throw new MealEditDeletedError(); }) });
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', record, edit })} /></Providers>);
  await openEdit('修改餐次'); await fireEvent.press(screen.getByRole('button', { name: '保存餐次' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('记录已删除，无法保存。'));
});

test('multi photo thumbnails switch hero photo without zooming and original viewer switches photos by swiping; broken photo does not hide another', async () => {
  const p = props({ photos: [{ id: 'one', uri: 'file:///one.jpg', available: true }, { id: 'two', uri: 'file:///two.jpg', available: true }], photoCount: 2 });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '切换到第 2 张照片' }));
  expect(screen.queryByLabelText('完整餐食照片，未裁切')).toBeNull();
  expect(screen.getByLabelText('本机餐食照片').props.source.uri).toBe('file:///two.jpg');
  await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe('file:///two.jpg');
  expect(screen.queryByRole('button', { name: '上一张' })).toBeNull();
  expect(screen.queryByRole('button', { name: '下一张' })).toBeNull();
  await fireEvent(screen.getByTestId('original-photo-pager'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe('file:///one.jpg');
  await fireEvent(screen.getByTestId('original-photo-pager'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 750, y: 0 } } });
  await fireEvent(screen.getByLabelText('完整餐食照片，未裁切'), 'error');
  expect(screen.queryByLabelText('完整餐食照片，未裁切')).toBeNull();
  await fireEvent(screen.getByTestId('original-photo-pager'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe('file:///one.jpg');
});

test('tapping the next photo before momentum ends opens the tapped original', async () => {
  const photos = [{ id: 'one', uri: 'file:///one.jpg', available: true }, { id: 'two', uri: 'file:///two.jpg', available: true }];
  await render(<Providers><MealResultScreen {...props({ photos, photoCount: 2 })} /></Providers>);
  expect(screen.getByText('第 1/2 张')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('查看餐食照片 2', { includeHiddenElements: true }));
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe(photos[1]!.uri);
  await fireEvent.press(screen.getByRole('button', { name: '关闭完整照片' }));
  expect(screen.getByText('第 2/2 张')).toBeTruthy();
});

test.each(['detail', 'result'] as const)('%s append entry offers camera and album through the same flow', async presentation => {
  const onAppend = jest.fn();
  await render(<Providers><MealResultScreen {...props({ presentation, onAppend })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '添加照片' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '从相册选择' })).toBeTruthy());
  await fireEvent.press(screen.getByRole('button', { name: '从相册选择' }));
  expect(onAppend).toHaveBeenCalledWith('library');
});

test.each([
  [{ ...record, job_state: 'queued' as const, consent_state: 'granted' as const, remaining_requests: 3 }, null, 1, '这一餐正在识别'],
  [{ ...record, job_state: 'queued' as const, consent_state: null }, null, 1, '请先识别这张照片'],
  [record, { jobId: 'pending', foods: [] }, 2, '请先确认或放弃'],
  [record, null, 5, '每餐最多 5 张照片'],
])('append blocked UI explains task / pending / photo limit', async (r, review, count, message) => {
  const onAppend = jest.fn();
  await render(<Providers><MealResultScreen {...props({ record: r, meal: { ...meal, jobState: r.job_state }, pendingAppend: review, photoCount: count, onAppend })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '添加照片' }));
  expect(screen.getByRole('alert')).toHaveTextContent(new RegExp(message));
  expect(onAppend).not.toHaveBeenCalled();
});

test('pending candidates start unchecked, confirm only selected items, discard passes empty selection', async () => {
  const onResolveAppend = jest.fn(async (_jobId: string, _indices: number[]) => {});
  const foods = [{ display_name: '米饭', kcal: 195, protein_g: 4, fat_g: 0.4, carbs_g: 42, visual_evidence: '米饭', estimated_portion_g: 150, portion_lower_g: 100, portion_upper_g: 200, preparation: '熟制', possible_hidden_ingredients: [], needs_user_confirmation: false }];
  await render(<Providers><MealResultScreen {...props({ pendingAppend: { jobId: 'pending', foods }, onResolveAppend })} /></Providers>);
  expect(screen.getByRole('button', { name: '确认新增食物' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('checkbox', { name: '米饭，约 195 kcal' }));
  await fireEvent.press(screen.getByRole('button', { name: '确认新增食物' }));
  await waitFor(() => expect(onResolveAppend).toHaveBeenCalledWith('pending', [0]));
  await fireEvent.press(screen.getByRole('button', { name: '全部放弃' }));
  await waitFor(() => expect(onResolveAppend).toHaveBeenCalledWith('pending', []));
});

test('pending append starts directly without a fee dialog', async () => {
  const onRetry = jest.fn(async () => {});
  const pending = { ...record, job_state: 'queued' as const, consent_state: null, idempotency_key: 'append_photo:v1:test' };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', record: pending, onRetry })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '开始识别' }));
  expect(screen.queryByText('重新识别这份餐食？')).toBeNull();
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test.each([1, 2])('detail menu has only date, type and photo deletion with %s photos', async photoCount => {
  const photos = Array.from({ length: photoCount }, (_, index) => ({ id: `photo-${index + 1}`, uri: `file:///photo-${index + 1}.jpg`, available: true }));
  const onConfirmDeletePhoto = jest.fn(async (_id: string) => {});
  const p = props({ presentation: 'detail', record, photos, photoCount, edit: editProps(), onAppend: jest.fn(), onConfirmDeletePhoto });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  if (photoCount > 1) {
    await fireEvent.press(screen.getByRole('button', { name: '切换到第 2 张照片' }));
  }
  await fireEvent.press(screen.getByRole('button', { name: '餐食更多操作' }));
  const buttons = within(screen.getByTestId('sheet-scroll-content')).getAllByRole('button');
  expect(buttons.map(button => button.props.accessibilityLabel)).toEqual(['修改日期', '修改餐次', '删除当前照片']);
  await fireEvent.press(screen.getByRole('button', { name: '删除当前照片' }));
  expect(await screen.findByText('删除这张餐食照片？')).toBeTruthy();
  expect(onConfirmDeletePhoto).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: /^删除$/ }));
  expect(onConfirmDeletePhoto).toHaveBeenCalledWith(`photo-${photoCount}`);
  expect(p.onConfirmDelete).not.toHaveBeenCalled();
  expect(p.onRetake).not.toHaveBeenCalled();
});

test.each(['detail', 'result'] as const)('%s header scroll placement and safe area remain scoped', async presentation => {
  await render(<Providers><MealResultScreen {...props({ presentation, edit: editProps() })} /></Providers>);
  const content = screen.getByTestId('meal-content');
  const header = screen.getByTestId('meal-header');
  if (presentation === 'detail') {
    expect(header).toHaveStyle({ paddingTop: 56 });
    expect(within(content).queryByRole('header', { name: '餐食详情' })).toBeNull();
    await fireEvent.scroll(content, { nativeEvent: { contentOffset: { y: 600, x: 0 } } });
    expect(within(header).getByRole('header', { name: '餐食详情' })).toBeTruthy();
    expect(within(header).getByRole('button', { name: '返回上一页' })).toBeTruthy();
    expect(within(header).getByRole('button', { name: '餐食更多操作' })).toBeTruthy();
  } else {
    expect(within(content).getByRole('header', { name: '识别结果' })).toBeTruthy();
  }
});

test.each([
  { running: true },
  { meal: { ...meal, jobState: 'queued' as const } },
  { meal: { ...meal, jobState: 'processing' as const } },
  { meal: { ...meal, jobState: 'retry_wait' as const } },
  { pendingAppend: { jobId: 'pending', foods: [] } },
  { replacement: { review: { status: 'pending' as const, mode: 'correction' as const, baseRevision: 1, targetPhotoId: 'current' }, oldFoods: [], policy: { defaultRemovedIds: [] }, jobId: 'new', path: 'photos/new.jpg', uri: 'file:///new.jpg', state: 'queued', error: null, foods: null } },
  { photoCount: 5 },
])('detail append button is disabled during unsafe states %o', async overrides => {
  const onAppend = jest.fn();
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', onAppend, ...overrides })} /></Providers>);
  expect(screen.getByTestId('result-action')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('result-action'));
  expect(screen.queryByRole('button', { name: '拍照添加' })).toBeNull();
  expect(onAppend).not.toHaveBeenCalled();
});

const replacement = { review: { status: 'pending' as const, mode: 'correction' as const, baseRevision: 1, targetPhotoId: 'current' }, oldFoods: [], policy: { defaultRemovedIds: [] }, jobId: 'new', path: 'photos/new.jpg', uri: 'file:///new.jpg', state: 'queued', error: null, foods: null };
test('pending local correction keeps original display, can request consent later or discard', async () => {
  const onResolveReplace = jest.fn(async (_accept: boolean, _selection?: import('../../src/infrastructure/persistence/replacePhotoRepository.ts').ReplaceSelection) => {}); const onRetry = jest.fn(async () => {});
  await render(<Providers><MealResultScreen {...props({ record, replacement, onResolveReplace, onRetry })} /></Providers>);
  expect(screen.getByLabelText('本机餐食照片').props.source.uri).toBe('file:///test.jpg');
  expect(screen.getByRole('header', { name: '待确认局部纠正' })).toBeTruthy();
  expect(screen.getByLabelText('所选纠正照片').props.source.uri).toBe('file:///new.jpg');
  expect(screen.queryByRole('button', { name: '确认纠正' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '重新识别所选照片' }));
  expect(onRetry).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: '放弃纠正' }));
  await waitFor(() => expect(onResolveReplace).toHaveBeenCalledWith(false));
});

test('successful correction preview confirms entire food list explicitly', async () => {
  const onResolveReplace = jest.fn(async (_accept: boolean, _selection?: import('../../src/infrastructure/persistence/replacePhotoRepository.ts').ReplaceSelection) => {});
  const foods = [{ display_name: '鸡蛋', kcal: 80, protein_g: 6, fat_g: 5, carbs_g: 1, visual_evidence: '鸡蛋', estimated_portion_g: 50, portion_lower_g: 40, portion_upper_g: 60, preparation: '熟制', possible_hidden_ingredients: [], needs_user_confirmation: false }];
  await render(<Providers><MealResultScreen {...props({ replacement: { ...replacement, state: 'completed', foods }, onResolveReplace })} /></Providers>);
  expect(screen.getByText('鸡蛋 · 80 kcal')).toBeTruthy(); expect(onResolveReplace).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '确认纠正' }));
  await waitFor(() => expect(onResolveReplace).toHaveBeenCalledWith(true, { selectedIndices: [0], removedFoodIds: [] }));
});

test('pending correction blocks append and correction entries', async () => {
  const onAppend = jest.fn();
  await render(<Providers><MealResultScreen {...props({ replacement, onAppend })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '添加照片' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/请先确认或放弃待确认局部纠正/); expect(onAppend).not.toHaveBeenCalled();
});

test('correction old/new checkboxes show delta; empty selection waits for explicit confirmation and keeps foods', async () => {
  const onResolveReplace = jest.fn(async (_accept: boolean, _selection?: import('../../src/infrastructure/persistence/replacePhotoRepository.ts').ReplaceSelection) => {});
  const food = { display_name: '鸡蛋', kcal: 80, protein_g: 6, fat_g: 5, carbs_g: 1, visual_evidence: '鸡蛋', estimated_portion_g: 50, portion_lower_g: 40, portion_upper_g: 60, preparation: '熟制', possible_hidden_ingredients: [], needs_user_confirmation: false };
  const preview = { ...replacement, state: 'completed', foods: [food], oldFoods: [{ id: 'old', meal_revision: 1, display_name: '米饭', kcal_est: 195, protein_g: 4, fat_g: 0.4, carbs_g: 42, status: 'active', source_photo_id: 'current', source_job_id: 'original', candidate_index: 0 }], policy: { ...replacement.policy,  } };
  await render(<Providers><MealResultScreen {...props({ replacement: preview, onResolveReplace })} /></Providers>);
  expect(screen.getByRole('checkbox', { name: '移除米饭，195 kcal' }).props.accessibilityState.checked).toBe(false);
  await fireEvent.press(screen.getByRole('checkbox', { name: '移除米饭，195 kcal' }));
  expect(screen.getByText('确认后 1 项食物；热量变化 -115 kcal')).toBeTruthy();
  await fireEvent.press(screen.getByRole('checkbox', { name: '加入鸡蛋，80 kcal' }));
  await fireEvent.press(screen.getByRole('button', { name: '确认纠正' }));
  expect(onResolveReplace).not.toHaveBeenCalled();
  expect(screen.getByText(/食物和营养估算未更新/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '确认保留原食物' }));
  await waitFor(() => expect(onResolveReplace).toHaveBeenCalledWith(true, { removedFoodIds: [], selectedIndices: [], confirmPhotoOnly: true }));
});

test('initial detail read has loading feedback, errors retry, auxiliary failure preserves meal', async () => {
  const onReloadDetail = jest.fn();
  const p = props({ meal: null, record: null, detailLoading: true, onReloadDetail });
  const result = await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.getByLabelText('正在读取餐食详情')).toBeTruthy();
  expect(screen.queryByText('记录可能已被删除')).toBeNull();
  await result.rerender(<Providers><MealResultScreen {...p} detailLoading={false} detailError="餐食详情读取失败，请重试。" /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '重新读取' }));
  expect(onReloadDetail).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('记录可能已被删除')).toBeNull();
  await result.rerender(<Providers><MealResultScreen {...props({ detailWarning: '照片列表读取失败', onReloadDetail })} /></Providers>);
  expect(screen.getByText('照片列表读取失败')).toBeTruthy();
  expect(screen.getByText('估算热量')).toBeTruthy();
});

test('pending consent authorization failure remains visible for retry', async () => {
  const pending = { ...record, job_state: 'queued' as const, consent_state: null };
  const onRetry = jest.fn(async () => { throw new Error('failed'); });
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', record: pending, onRetry })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '开始识别' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('failed'));
});

test('retry failure requires a new tap and creates a fresh intent', async () => {
  const onRetry = jest.fn<ComponentProps<typeof MealResultScreen>['onRetry']>(async intent => {
    expect(intent.consume()).toBe(true);
    if (onRetry.mock.calls.length === 1) throw new Error('disk');
  });
  await render(<Providers><MealResultScreen {...props({ record: { ...record, job_state: 'failed_final', meal_status: 'failed_final', last_error_class: 'network' }, meal: { ...meal, status: 'failed_final', jobState: 'failed_final' }, onRetry })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '重新识别这份餐食' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('disk'));
  expect(screen.queryByRole('header', { name: '重新识别这份餐食？' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '重新识别这份餐食' }));
  await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(2));
  expect(onRetry.mock.calls[0]?.[0]).not.toBe(onRetry.mock.calls[1]?.[0]);
});


const namedFood = { display_name: '鸡蛋(新照片)', kcal: 80, protein_g: 6, fat_g: 5, carbs_g: 1, visual_evidence: '鸡蛋', estimated_portion_g: 50, portion_lower_g: 40, portion_upper_g: 60, preparation: '熟制', possible_hidden_ingredients: [], needs_user_confirmation: false };
test('append review cleans names in text and accessibility labels without changing selected candidates', async () => {
  const onResolveAppend = jest.fn(async (_job: string, _indices: number[]) => {});
  const pendingAppend = { jobId: 'named-append', foods: [namedFood] };
  await render(<Providers><MealResultScreen {...props({ pendingAppend, onResolveAppend })} /></Providers>);
  expect(screen.getByText('鸡蛋 · 80 kcal')).toBeTruthy();
  await fireEvent.press(screen.getByRole('checkbox', { name: '鸡蛋，约 80 kcal' }));
  await fireEvent.press(screen.getByRole('button', { name: '确认新增食物' }));
  await waitFor(() => expect(onResolveAppend).toHaveBeenCalledWith('named-append', [0]));
  expect(namedFood.display_name).toBe('鸡蛋(新照片)');
});

test('correction review cleans both old and new food names, preserving IDs and candidate indices', async () => {
  const onResolveReplace = jest.fn(async (_accept: boolean, _selection?: import('../../src/infrastructure/persistence/replacePhotoRepository.ts').ReplaceSelection) => {});
  const oldFood = { id: 'old-named', meal_revision: 1, display_name: '米饭（旧照片）', kcal_est: 195, protein_g: 4, fat_g: 0.4, carbs_g: 42, status: 'active', source_photo_id: 'current', source_job_id: 'original', candidate_index: 0 };
  const preview = { ...replacement, state: 'completed', foods: [namedFood], oldFoods: [oldFood] };
  await render(<Providers><MealResultScreen {...props({ replacement: preview, onResolveReplace })} /></Providers>);
  expect(screen.getByText('米饭 · 195 kcal')).toBeTruthy();
  expect(screen.getByText('鸡蛋 · 80 kcal')).toBeTruthy();
  expect(screen.queryByRole('checkbox', { name: /旧照片|新照片/ })).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: '移除米饭，195 kcal' }));
  expect(screen.getByRole('checkbox', { name: '加入鸡蛋，80 kcal' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '确认纠正' }));
  await waitFor(() => expect(onResolveReplace).toHaveBeenCalledWith(true, { selectedIndices: [0], removedFoodIds: ['old-named'] }));
  expect(oldFood.display_name).toBe('米饭（旧照片）');
  expect(namedFood.display_name).toBe('鸡蛋(新照片)');
});

test('correction chip displays a cleaned name but keeps the original editable hint and AI payload', async () => {
  const raw = '米饭（原始说明）';
  const onCorrect = jest.fn<ComponentProps<typeof MealResultScreen>['onCorrect']>(async () => {});
  await render(<Providers><MealResultScreen {...props({ record: { ...record, snapshot_foods_json: JSON.stringify([{ display_name: raw, kcal: 100 }]) }, onCorrect })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '不对？补充说明' }));
  await fireEvent.press(screen.getByRole('button', { name: '把米饭带入补充说明' }));
  expect(screen.getByLabelText('补充食物说明').props.value).toBe(raw);
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  await waitFor(() => expect(onCorrect).toHaveBeenCalledWith(raw, record.photo_id, expect.any(Object)));
});

test('result menu offers retry and whole-record deletion only', async () => {
  const onConfirmDeletePhoto = jest.fn(async (_id: string) => {});
  const p = props({ presentation: 'result', record, onAppend: jest.fn(), edit: editProps(), onConfirmDeletePhoto });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '餐食更多操作' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '删除这条记录' })).toBeTruthy());
  const buttons = within(screen.getByTestId('sheet-scroll-content')).getAllByRole('button');
  expect(buttons.map(button => button.props.accessibilityLabel)).toEqual(['重新识别', '删除这条记录']);
  await fireEvent.press(screen.getByRole('button', { name: '删除这条记录' }));
  expect(await screen.findByRole('header', { name: '删除这条饮食记录？' })).toBeTruthy();
  expect(screen.queryAllByText(/识别结果和食物明细会一起删除|删除后不能撤销|仍可能执行并收费/)).toHaveLength(0);
  expect(screen.getByRole('button', { name: '删除' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '保留' }));
  expect(screen.queryByRole('header', { name: '删除这条饮食记录？' })).toBeNull();
  expect(p.onConfirmDelete).not.toHaveBeenCalled();
  expect(onConfirmDeletePhoto).not.toHaveBeenCalled();
});

test('result bottom add photo is a secondary button as wide as 完成记录', async () => {
  const onAppend = jest.fn();
  await render(<Providers><MealResultScreen {...props({ presentation: 'result', record, onAppend })} /></Providers>);
  const complete = screen.getByTestId('result-action');
  const append = screen.getByRole('button', { name: '添加照片' });
  const appendStyle = StyleSheet.flatten(append.props.style);
  const completeStyle = StyleSheet.flatten(complete.props.style);
  expect(appendStyle).toMatchObject({ flex: 1, minHeight: completeStyle.minHeight, borderRadius: completeStyle.borderRadius, borderWidth: 1 });
  expect(completeStyle.flex).toBe(1);
  expect(appendStyle.backgroundColor).toBeTruthy();
  expect(appendStyle.backgroundColor).not.toBe('transparent');
  // 两个按钮各自独占一行相同的 actions 容器，因而等宽。
  expect(StyleSheet.flatten(screen.getByTestId('result-append-row').props.style)).toEqual(StyleSheet.flatten(complete.parent!.props.style));
  await fireEvent.press(append);
  await waitFor(() => expect(screen.getByRole('button', { name: '拍照添加' })).toBeTruthy());
});

const unreliableRecord: MealListRow = { ...record, meal_status: 'completed', job_state: 'completed' };
test('unreliable result offers only 重新拍摄: no 换这张, no 添加照片, and no 餐次 chips', async () => {
  const p = props({ meal: null, record: unreliableRecord, onAppend: jest.fn() });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.getByText('无法可靠识别')).toBeTruthy();
  expect(screen.getByText('这张照片不足以估算 · 不计入今日估算')).toBeTruthy();
  expect(screen.queryByRole('header', { name: '食物列表' })).toBeNull();
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();
  expect(screen.queryByText(/换这张/)).toBeNull();
  expect(screen.queryByRole('button', { name: /换这张/ })).toBeNull();
  const primary = screen.getByTestId('result-action');
  expect(primary.props.accessibilityLabel).toBe('重新拍摄');
  expect(within(primary).getByText('重新拍摄')).toBeTruthy();
  expect(screen.queryByTestId('result-append-row')).toBeNull();
  expect(screen.queryByRole('button', { name: '添加照片' })).toBeNull();
  expect(screen.queryByTestId('result-meal-type')).toBeNull();
  expect(screen.queryByText('餐次')).toBeNull();
  for (const name of ['早餐', '午餐', '晚餐', '加餐']) expect(screen.queryByRole('button', { name })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '重新拍摄' }));
  expect(p.onRetake).toHaveBeenCalledTimes(1);
  expect(p.onRetake).toHaveBeenCalledWith();
  expect(p.onComplete).not.toHaveBeenCalled();
});

test('recognized result still shows 餐次 chips with 添加照片', async () => {
  await render(<Providers><MealResultScreen {...props({ presentation: 'result', record, onAppend: jest.fn() })} /></Providers>);
  expect(screen.getByTestId('result-meal-type')).toBeTruthy();
  expect(screen.getByText('餐次')).toBeTruthy();
  for (const name of ['早餐', '午餐', '晚餐', '加餐']) expect(screen.getByRole('button', { name })).toBeTruthy();
  expect(screen.getByRole('button', { name: '添加照片' })).toBeTruthy();
});

test('missing local photo failure also offers 重新拍摄 for a single-photo meal without foods', async () => {
  const p = props({ meal: null, record: { ...unreliableRecord, meal_status: 'failed_final', job_state: 'failed_final', photo_status: 'missing', last_error_class: 'photo_missing', result_json: null } });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '重新拍摄' }));
  expect(p.onRetake).toHaveBeenCalledTimes(1);
});

test.each([
  { photoCount: 2 },
  { record: { ...unreliableRecord, snapshot_foods_json: JSON.stringify([{ display_name: '米饭', kcal: 100 }]) } },
])('重新拍摄 is not offered when the meal has other photos or counted foods %#', async overrides => {
  const p = props({ meal: null, record: unreliableRecord, ...overrides });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.queryByRole('button', { name: '重新拍摄' })).toBeNull();
  expect(screen.queryByRole('button', { name: /换这张/ })).toBeNull();
  expect(p.onRetake).not.toHaveBeenCalled();
});

const unrecognizedDetail = (overrides: Partial<ComponentProps<typeof MealResultScreen>> = {}) =>
  props({ presentation: 'detail', meal: null, record: { ...record, meal_status: 'completed', job_state: 'completed' }, onAppend: jest.fn(), ...overrides });

test('detail without foods has no 添加照片, only 重新拍摄 which behaves like the result page', async () => {
  const p = unrecognizedDetail();
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.queryByRole('button', { name: '添加照片' })).toBeNull();
  expect(screen.queryByText('添加照片')).toBeNull();
  const primary = screen.getByTestId('result-action');
  expect(primary.props.accessibilityLabel).toBe('重新拍摄');
  expect(primary).not.toBeDisabled();
  await fireEvent.press(primary);
  expect(p.onRetake).toHaveBeenCalledTimes(1);
  expect(p.onRetake).toHaveBeenCalledWith();
  expect(screen.queryByRole('button', { name: '拍照添加' })).toBeNull();
  expect(p.onAppend).not.toHaveBeenCalled();
  expect(p.onComplete).not.toHaveBeenCalled();
});

test.each([
  { photoCount: 2 },
  { record: { ...record, meal_status: 'queued', job_state: 'queued' as const } },
  { record: null },
])('detail without foods or retake uses the header for return %o', async overrides => {
  const p = unrecognizedDetail(overrides);
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  expect(screen.queryByRole('button', { name: '添加照片' })).toBeNull();
  expect(screen.queryByRole('button', { name: '重新拍摄' })).toBeNull();
  expect(screen.queryByText(/添加照片/)).toBeNull();
  expect(screen.queryByTestId('result-action')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '返回上一页' }));
  expect(p.onBack).toHaveBeenCalledTimes(1);
  expect(p.onRetake).not.toHaveBeenCalled();
  expect(p.onAppend).not.toHaveBeenCalled();
  expect(p.onComplete).not.toHaveBeenCalled();
});

test.each([
  { meal },
  { meal: null, record: { ...record, snapshot_foods_json: JSON.stringify([{ display_name: '米饭', kcal: 100 }]) } },
])('detail with recognized foods still offers 添加照片 %#', async overrides => {
  const p = props({ presentation: 'detail', onAppend: jest.fn(), ...overrides });
  await render(<Providers><MealResultScreen {...p} /></Providers>);
  const primary = screen.getByTestId('result-action');
  expect(primary.props.accessibilityLabel).toBe('添加照片');
  expect(screen.queryByRole('button', { name: '重新拍摄' })).toBeNull();
  await fireEvent.press(primary);
  expect(screen.getByRole('button', { name: '拍照添加' })).toBeTruthy();
  expect(p.onRetake).not.toHaveBeenCalled();
});

test('a queued photo without a usable cost consent offers re-confirmation instead of staying stuck', async () => {
  const onRetry = jest.fn(async () => {});
  const r = { ...record, job_state: 'queued' as const, meal_status: 'queued' as const, consent_state: null };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', record: r, meal: { ...meal, status: 'queued', jobState: 'queued' }, onRetry })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '开始识别' }));
  await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1));
});

test('FOOD-2 evidence-only fish survives reopening detail without no-food copy or destructive retake', async () => {
  const result = { food_items: [], shared_plate_or_portion_ambiguous: true, unreliable_image: false, uncertainty_notes: [],
    excluded_items: [{ display_name: '香辣烤鱼', visual_evidence: '整鱼覆辣椒，周围有红油', preparation: '烤',
      exclusion_reason: '个人摄入不明', portion: { group: 'fish', region: '主盘', scope: 'shared', kind: 'mixed', size: 'large', basis: '' } }] };
  await render(<Providers><MealResultScreen {...props({ meal: null, presentation: 'detail',
    record: { ...record, result_json: JSON.stringify(result) } })} /></Providers>);
  expect(screen.getByText('已识别食物，营养未估算')).toBeTruthy();
  expect(screen.getByText('香辣烤鱼')).toBeTruthy();
  expect(screen.getByText(/整鱼覆辣椒/)).toBeTruthy();
  expect(screen.getByText('个人摄入不明')).toBeTruthy();
  expect(screen.queryByText('没有识别出食物')).toBeNull();
  expect(screen.queryByText('食物线索尚未生成')).toBeNull();
  expect(screen.queryByRole('button', { name: '重新拍摄' })).toBeNull();
});

test('FOOD-2 parse failure shows technical copy instead of a missing-food label', async () => {
  await render(<Providers><MealResultScreen {...props({ meal: null, record: { ...record, meal_status: 'failed_final',
    job_state: 'failed_final', last_error_class: 'response_parse', result_json: null } })} /></Providers>);
  expect(screen.getByText(/识别结果暂时无法可靠解析/)).toBeTruthy();
  expect(screen.queryByText('没有识别出食物')).toBeNull();
  expect(screen.queryByText('食物线索尚未生成')).toBeNull();
});

test('FOOD-2 mixed meal labels the excluded dish while keeping the counted estimate', async () => {
  const result = { food_items: [], shared_plate_or_portion_ambiguous: true, unreliable_image: false, uncertainty_notes: [],
    excluded_items: [{ display_name: '麻辣香锅', portion: { group: 'wok', region: '桌中', scope: 'shared', kind: 'mixed', size: 'large', basis: '' } }] };
  await render(<Providers><MealResultScreen {...props({ record: { ...record, result_json: JSON.stringify(result),
    snapshot_foods_json: JSON.stringify([{ display_name: '米饭', kcal: 100 }]) } })} /></Providers>);
  expect(screen.getByText('麻辣香锅')).toBeTruthy();
  expect(screen.getByText('营养未估算')).toBeTruthy();
  expect(screen.getByText(/暂未计入/)).toBeTruthy();
  expect(screen.queryByText('已识别食物，营养未估算')).toBeNull();
});

test('photo intake selectors distinguish mixed ratios and update only the targeted photo group', async () => {
  const onChangePhotoIntake = jest.fn<NonNullable<ComponentProps<typeof MealResultScreen>['onChangePhotoIntake']>>(async () => {});
  const photos = [{ id: 'first', uri: 'file:///first.jpg', available: true }, { id: 'second', uri: 'file:///second.jpg', available: true }];
  await render(<Providers><MealResultScreen {...props({ onChangePhotoIntake, photos, photoCount: 2,
    record: { ...record, snapshot_foods_json: JSON.stringify([
      { id: 'rice', source_photo_id: 'first', intake_ratio: 1, display_name: '米饭', kcal: 130 },
      { id: 'fish', source_photo_id: 'first', intake_ratio: 0.5, display_name: '香辣烤鱼', kcal: 400 },
      { id: 'greens', source_photo_id: 'second', intake_ratio: 0.5, display_name: '青菜', kcal: 70 },
      { id: 'egg', source_photo_id: null, intake_ratio: 0.25, display_name: '鸡蛋', kcal: 30 },
    ]) } })} /></Providers>);
  expect(screen.queryByRole('radio', { name: /^照片 1 /, checked: true })).toBeNull();
  expect(screen.getByText('自定义')).toBeTruthy();
  expect(screen.getByRole('radio', { name: '照片 2 ½ 份', checked: true })).toBeTruthy();
  expect(screen.getByRole('radio', { name: '未关联照片 ¼ 份', checked: true })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: '不对？补充说明' })).toHaveLength(1);
  expect(onChangePhotoIntake).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('radio', { name: '照片 1 ¼ 份' }));
  await fireEvent.press(screen.getByRole('radio', { name: '照片 2 整份' }));
  await fireEvent.press(screen.getByRole('radio', { name: '未关联照片 ½ 份' }));
  expect(onChangePhotoIntake.mock.calls).toEqual([['first', 0.25], ['second', 1], [null, 0.5]]);
});

test('UX-2 completed detail keeps the nutrition visible without a queue progress bar', async () => {
  const onOpenAppendJob = jest.fn<(jobId: string) => void>();
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', onOpenAppendJob,
    meal: { ...meal, jobState: 'processing' }, record: { ...record, job_state: 'processing', idempotency_key: 'append_photo:v1:meal:operation' } })} /></Providers>);
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByText('照片已保存')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '查看新增照片识别' }));
  expect(onOpenAppendJob).toHaveBeenCalledWith(record.job_id);
});

test('the single correction entry submits only the chosen available photo', async () => {
  const onCorrect = jest.fn<ComponentProps<typeof MealResultScreen>['onCorrect']>(async () => {});
  const photos = [
    { id: 'missing', uri: 'file:///missing.jpg', available: false },
    { id: 'second', uri: 'file:///second.jpg', available: true },
    { id: 'third', uri: 'file:///third.jpg', available: true },
  ];
  await render(<Providers><MealResultScreen {...props({ onCorrect, photos, photoCount: 3, record: {
    ...record, snapshot_foods_json: JSON.stringify([{ id: 'food', source_photo_id: 'third', display_name: '白菜', kcal: 32 }]),
  } })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '不对？补充说明' }));
  expect(screen.getByRole('button', { name: '照片 1' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '照片 2（已选）' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '照片 3' }));
  await fireEvent.press(screen.getByRole('button', { name: '把白菜带入补充说明' }));
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  expect(onCorrect).toHaveBeenCalledWith('白菜', 'third', expect.any(Object));
});

test('UX-2 correction input is multiline inside the keyboard-aware sheet with a separate action', async () => {
  await render(<Providers><MealResultScreen {...props({ record: { ...record, snapshot_foods_json: JSON.stringify([{ display_name: '米饭', kcal: 100 }]) } })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '不对？补充说明' }));
  const sheet = screen.getByTestId('keyboard-aware-sheet');
  const input = within(sheet).getByTestId('correction-input');
  const scroll = within(sheet).getByTestId('sheet-scroll-content');
  expect(within(scroll).getByTestId('correction-input').props.multiline).toBe(true);
  expect(within(scroll).queryByRole('button', { name: '重新识别' })).toBeNull();
  await fireEvent.changeText(input, '米饭\n少量汤汁');
  expect(within(sheet).getByTestId('correction-input').props.value).toBe('米饭\n少量汤汁');
  expect(within(sheet).getByRole('button', { name: '重新识别' }).props.accessibilityState.disabled).toBe(false);
});

test('F-03 re-recognition ratio reset is visible instead of silent', async () => {
  const result = { food_items: [], shared_plate_or_portion_ambiguous: false, unreliable_image: false,
    uncertainty_notes: [], ratio_carryover: { reset: [{ display_name: '米饭', previous_ratios: [0.5] }] } };
  await render(<Providers><MealResultScreen {...props({ record: { ...record, result_json: JSON.stringify(result) } })} /></Providers>);
  expect(screen.getByText(/米饭.*无法安全匹配原比例.*已重置为 1 份/)).toBeTruthy();
});

test('F-01 evidence-only detail keeps correction and append actions', async () => {
  const onCorrect = jest.fn<NonNullable<ComponentProps<typeof MealResultScreen>['onCorrect']>>(async () => {});
  const onAppend = jest.fn();
  const result = { food_items: [], shared_plate_or_portion_ambiguous: true, unreliable_image: false, uncertainty_notes: [],
    excluded_items: [{ display_name: '香辣烤鱼', visual_evidence: '整鱼覆辣椒', preparation: '烤', exclusion_reason: '个人摄入不明',
      portion: { group: 'fish', region: '主盘', scope: 'shared', kind: 'mixed', size: 'large', basis: '' } }] };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', meal: null, onCorrect, onAppend,
    record: { ...record, result_json: JSON.stringify(result) } })} /></Providers>);
  expect(screen.getByRole('button', { name: '添加照片' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '不对？补充说明' })).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: '添加照片' }));
  await fireEvent.press(screen.getByRole('button', { name: '拍照添加' }));
  expect(onAppend).toHaveBeenCalledWith('camera');

  await fireEvent.press(screen.getByRole('button', { name: '不对？补充说明' }));
  await fireEvent.changeText(screen.getByTestId('correction-input'), '这是一份共享的鱼');
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  await waitFor(() => expect(onCorrect).toHaveBeenCalledWith('这是一份共享的鱼', 'photo', expect.any(Object)));
});

test('F-02 carried excluded evidence stays visible after append and solved names are hidden', async () => {
  const evidence = (display_name: string, scope: 'shared' | 'uncertain') => ({ display_name, visual_evidence: `${display_name} 的可见证据`,
    preparation: '烤', exclusion_reason: '个人摄入不明', portion: { group: display_name, region: '主盘', scope, kind: 'mixed', size: 'large', basis: '' } });
  const result = { food_items: [], shared_plate_or_portion_ambiguous: true, unreliable_image: false, uncertainty_notes: [],
    excluded_items: [evidence('麻辣香锅', 'shared')],
    carried_excluded_items: [evidence('香辣烤鱼', 'uncertain'), evidence('香辣烤鱼', 'uncertain'), evidence('鸡蛋', 'uncertain')],
    portion_warning: true };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', record: { ...record,
    result_json: JSON.stringify(result), snapshot_foods_json: JSON.stringify([{ display_name: '米饭', kcal: 100 }, { display_name: '鸡蛋', kcal: 80 }]) } })} /></Providers>);
  expect(screen.getByText('香辣烤鱼')).toBeTruthy();
  expect(screen.getByText('麻辣香锅')).toBeTruthy();
  expect(screen.getAllByText('营养未估算')).toHaveLength(2);
});

test('F-02 historical accepted append evidence is merged into the detail view', async () => {
  const fish = { display_name: '香辣烤鱼', visual_evidence: '整鱼覆辣椒', preparation: '烤', exclusion_reason: '个人摄入不明',
    portion: { group: 'fish', region: '主盘', scope: 'shared' as const, kind: 'mixed' as const, size: 'large' as const, basis: '' } };
  const result = { food_items: [], shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: [] };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', historicalExcluded: [fish],
    record: { ...record, result_json: JSON.stringify(result) } })} /></Providers>);
  expect(screen.getByText('香辣烤鱼')).toBeTruthy();
});

test('0.3.16 N2 the AI estimate note shows only when the meal has a nutrition estimate', async () => {
  await render(<Providers><MealResultScreen {...props()} /></Providers>);
  expect(screen.getByText('AI 估算，实际摄入可能随份量和做法变化。')).toBeTruthy();
  await screen.unmount();
  await render(<Providers><MealResultScreen {...props({ meal: { ...meal, nutrition: null } })} /></Providers>);
  expect(screen.queryByText('AI 估算，实际摄入可能随份量和做法变化。')).toBeNull();
});

test.each([
  ['not started', { consent_state: null, remaining_requests: null }, '当前无法使用 AI 识别。'],
  ['request sent without a result', { consent_state: 'granted' as const, remaining_requests: 0 }, '本次识别请求已发出但没有得到结果，不会自动重试，可点击「开始识别」重试。'],
  ['delivery uncertain', { consent_state: 'delivery_uncertain' as const, remaining_requests: 0 }, '上次请求可能已送达，再次识别可能重复计费，需要时请点击「开始识别」重试。'],
])('0.3.16 N1 queued photo status (%s) has no per-request fee-confirmation wording', async (_name, consent, expected) => {
  const queued = { ...record, job_state: 'queued' as const, attempts: 0, result_json: null, ...consent };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', meal: { ...meal, status: 'queued', nutrition: null, names: [] }, record: queued })} /></Providers>);
  expect(screen.getByText(expected)).toBeTruthy();
  expect(screen.queryByText(/尚未确认当前 Key|已确认费用|请重新确认|确认费用/)).toBeNull();
  expect(screen.queryByText('重新识别这份餐食？')).toBeNull();
});

test.each([
  ['queued', '等待识别'], ['processing', '正在识别'], ['retry_wait', '等待重试'], ['failed_final', '识别未完成'],
] as const)('%s detail groups status, time and photo without repeating them', async (state, label) => {
  const pending = { ...record, meal_status: state, job_state: state, result_json: null,
    consent_state: 'granted' as const, remaining_requests: 1, last_error_class: state === 'failed_final' ? 'network' : null };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', meal: null, record: pending, edit: editProps() })} /></Providers>);
  const card = within(screen.getByTestId('meal-status-content'));
  expect(card.getByRole('header', { name: label })).toBeTruthy();
  expect(card.getByText('11月3日 08:00')).toBeTruthy();
  expect(screen.getAllByText(label)).toHaveLength(1);
  expect(screen.queryByText(/照片已保存|暂无食物明细|照片 1|已排队，等待识别/)).toBeNull();
  expect(screen.getAllByRole('button', { name: '返回上一页' })).toHaveLength(1);
  expect(screen.queryAllByRole('button', { name: '餐食更多操作' })).toHaveLength(state === 'queued' ? 0 : 1);
  expect(card.queryByRole('button', { name: '编辑餐食照片' })).toBeNull();
  await fireEvent.press(card.getByRole('button', { name: '查看完整餐食照片' }));
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe('file:///test.jpg');
});

test('failed detail keeps retry available and limits the top menu to meal metadata', async () => {
  const onRetry = jest.fn<ComponentProps<typeof MealResultScreen>['onRetry']>(async intent => {
    expect(intent.consume()).toBe(true);
  });
  const failed = { ...record, meal_status: 'failed_final' as const, job_state: 'failed_final' as const,
    result_json: null, last_error_class: 'network' };
  await render(<Providers><MealResultScreen {...props({ presentation: 'detail', meal: null, record: failed, onRetry, edit: editProps() })} /></Providers>);
  expect(within(screen.getByTestId('meal-status-content')).getByText('网络请求未完成')).toBeTruthy();
  expect(screen.getByText('重试可能产生调用费用')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '餐食更多操作' }));
  const buttons = within(screen.getByTestId('sheet-scroll-content')).getAllByRole('button');
  expect(buttons.map(button => button.props.accessibilityLabel)).toEqual(['修改日期', '修改餐次']);
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭餐食操作' })[0]!);
  await fireEvent.press(screen.getByRole('button', { name: '重新识别' }));
  await waitFor(() => expect(onRetry).toHaveBeenCalledWith(expect.any(Object), 'photo'));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test.each(['result', 'detail'] as const)('%s five-photo thumbnails switch active photo and hero opens originals without losing viewer navigation', async presentation => {
  const photos = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, uri: `file:///p${i}.jpg`, thumbnailUri: `file:///p${i}.thumb.jpg`, available: true }));
  const pending = { ...record, meal_status: 'processing' as const, job_state: 'processing' as const, result_json: null };
  await render(<Providers><MealResultScreen {...props({ photos, photoCount: 5, presentation,
    ...(presentation === 'detail' ? { meal: null, record: pending } : {}) })} /></Providers>);
  for (let i = 0; i < 5; i++) {
    const button = screen.getByRole('button', { name: presentation === 'detail' ? `查看第 ${i + 1} 张完整照片` : `切换到第 ${i + 1} 张照片` });
    expect(within(button).getByLabelText(`第 ${i + 1} 张照片缩略图`).props.source.uri).toBe(photos[i]!.thumbnailUri);
    await fireEvent.press(button);
    if (presentation === 'result') {
      expect(screen.queryByLabelText('完整餐食照片，未裁切')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
    }
    expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe(photos[i]!.uri);
    await fireEvent.press(screen.getByRole('button', { name: '关闭完整照片' }));
  }
  await fireEvent.press(screen.getByRole('button', { name: presentation === 'detail' ? '查看第 5 张完整照片' : '切换到第 5 张照片' }));
  if (presentation === 'result') await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe(photos[4]!.uri);
  for (let i = 3; i >= 0; i--) {
    await fireEvent(screen.getByTestId('original-photo-pager'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: i * 750, y: 0 } } });
    expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe(photos[i]!.uri);
  }
  await fireEvent.press(screen.getByRole('button', { name: '关闭完整照片' }));
  if (presentation === 'result') expect(screen.getByText('第 1/5 张')).toBeTruthy();
});

test('missing or corrupt thumbnail falls back independently; failed files do not hide another photo', async () => {
  const photos = [
    { id: 'new', uri: 'file:///new.jpg', thumbnailUri: 'file:///new.thumb.jpg', available: true },
    { id: 'legacy', uri: 'file:///legacy.png', available: true },
    { id: 'deleted', uri: 'file:///deleted.jpg', available: false },
  ];
  await render(<Providers><MealResultScreen {...props({ photos, photoCount: 3 })} /></Providers>);
  await fireEvent(screen.getByLabelText('第 1 张照片缩略图'), 'error');
  expect(screen.getByLabelText('第 1 张照片缩略图').props.source.uri).toBe('file:///new.jpg');
  await fireEvent(screen.getByLabelText('第 1 张照片缩略图'), 'error');
  expect(screen.queryByLabelText('第 1 张照片缩略图')).toBeNull();
  expect(screen.getByLabelText('第 2 张照片缩略图').props.source.uri).toBe('file:///legacy.png');
  expect(screen.queryByRole('button', { name: '切换到第 3 张照片' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '切换到第 1 张照片' }));
  await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe('file:///new.jpg');
});

test('removing last photo clamps selection and a changed photo URI retries its thumbnail', async () => {
  const photos = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, uri: `file:///p${i}.jpg`, thumbnailUri: `file:///p${i}.thumb.jpg`, available: true }));
  const app = await render(<Providers><MealResultScreen {...props({ photos, photoCount: 5 })} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '切换到第 5 张照片' }));
  await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
  await app.rerender(<Providers><MealResultScreen {...props({ photos: photos.slice(0, 4), photoCount: 4 })} /></Providers>);
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe(photos[3]!.uri);
  await fireEvent.press(screen.getByRole('button', { name: '关闭完整照片' }));
  expect(screen.getByText('第 4/4 张')).toBeTruthy();
  await fireEvent(screen.getByLabelText('第 4 张照片缩略图'), 'error');
  const updated = photos.slice(0, 4).map((p, i) => i === 3 ? { ...p, uri: 'file:///updated.jpg', thumbnailUri: 'file:///updated.thumb.jpg' } : p);
  await app.rerender(<Providers><MealResultScreen {...props({ photos: updated, photoCount: 4 })} /></Providers>);
  expect(screen.getByLabelText('第 4 张照片缩略图').props.source.uri).toBe('file:///updated.thumb.jpg');
  await fireEvent.press(screen.getByRole('button', { name: '切换到第 4 张照片' }));
  await fireEvent.press(screen.getByRole('button', { name: '查看完整餐食照片' }));
  expect(screen.getByLabelText('完整餐食照片，未裁切').props.source.uri).toBe('file:///updated.jpg');
});
