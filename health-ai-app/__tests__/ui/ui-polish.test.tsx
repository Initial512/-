import { afterEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Animated, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { NumberText } from '../../src/ui/oura/Texture.tsx';
import { SegmentedControl } from '../../src/ui/oura/premium/SegmentedControl.tsx';
import { StepProgress } from '../../src/ui/oura/premium/StepProgress.tsx';
import { RecognitionProgressScreen } from '../../src/features/meals/RecognitionProgressScreen.tsx';
import { RecognitionStatusCard } from '../../src/features/meals/RecognitionStatusCard.tsx';
import { DatePickerSheet } from '../../src/features/records/RecordsScreen.tsx';
import { EmptyState } from '../../src/ui/moonlight/Page.tsx';
import type { RecognitionStatusInput } from '../../src/features/meals/recognitionStatus.ts';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
let mockReduceMotion = true;
jest.mock('../../src/ui/moonlight/theme.tsx', () => {
  const actual = jest.requireActual<typeof import('../../src/ui/moonlight/theme.tsx')>('../../src/ui/moonlight/theme.tsx');
  return { ...actual, useMoonlight: () => ({ ...actual.useMoonlight(), reduceMotion: mockReduceMotion }) };
});
afterEach(() => { mockReduceMotion = true; jest.restoreAllMocks(); });
function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, bottom: 24, left: 0, right: 0 } }}><MoonlightProvider>{children}</MoonlightProvider></SafeAreaProvider>;
}
const input: RecognitionStatusInput = { jobState: 'queued', consentState: 'granted', consentMatches: true, remainingRequests: 3, hasKey: true, paused: false };
test.each([
  [{ hasKey: false }, '等待设置 AI Key'], [{ hasKey: null }, 'AI 状态暂不可用'],
  [{ paused: true }, '识别已暂停'], [{ consentMatches: false }, '等待确认识别费用'],
  [{ remainingRequests: 0 }, '等待确认识别费用'], [{}, '排队等待识别'],
  [{ jobState: 'processing' }, '正在识别'], [{ jobState: 'retry_wait' }, '等待重试'],
  [{ jobState: 'failed_final' }, '识别未完成'], [{ consentState: 'delivery_uncertain' }, '请求送达状态不明'],
  [{ jobState: 'completed', appendReviewPending: true }, '识别完成，新增食物待确认'],
] as [Partial<RecognitionStatusInput>, string][])('识别状态 %s', async (override, title) => {
  await render(<Providers><RecognitionStatusCard input={{ ...input, ...override }} placement="2026-11-04 · 午餐" /></Providers>);
  expect(screen.getByText(title)).toBeTruthy();
  expect(screen.getByText('照片已保存不代表已计入摄入。')).toBeTruthy();
  expect(screen.getByText('保存在本机 · 2026-11-04 · 午餐')).toBeTruthy();
  expect(screen.getByTestId('step-progress-indeterminate')).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
});

test('等待页照片下只有一张状态卡，保留标题返回和底部动作', async () => {
  const onReturn = jest.fn();
  await render(<Providers><RecognitionProgressScreen title="正在识别" photoUri="file:///synthetic.jpg" photoLabel="餐食照片"
    recognition={{ ...input, jobState: 'processing' }} returnLabel="返回首页" onReturn={onReturn} /></Providers>);
  expect(screen.getAllByTestId('recognition-status-card')).toHaveLength(1);
  expect(screen.getByLabelText('餐食照片')).toBeTruthy();
  expect(screen.queryByText('AI 正在识别这张照片')).toBeNull();
  expect(screen.queryByText('照片已保存，识别结果会更新到这餐。')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '返回首页' }));
  expect(onReturn).toHaveBeenCalledTimes(1);
});

test('补记确认区随日期餐次更新，浏览模式没有餐次摘要', async () => {
  const onConfirm = jest.fn();
  const base = { visible: true, selected: '2026-11-04', today: '2026-11-04', recordDates: new Set<string>(), onClose: jest.fn(), onPick: jest.fn() };
  const view = await render(<Providers><DatePickerSheet {...base} backfill={{ minDate: '2026-11-01', onConfirm }} /></Providers>);
  expect(screen.getByTestId('backfill-summary')).toHaveTextContent('11月4日 · 午餐');
  await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
  await fireEvent.press(screen.getByRole('button', { name: /^11月3日/ }));
  expect(screen.getByTestId('backfill-summary')).toHaveTextContent('11月3日 · 晚餐');
  await fireEvent.press(screen.getByRole('button', { name: '确认补记 11月3日' }));
  expect(onConfirm).toHaveBeenCalledWith('2026-11-03', '晚餐');
  await view.rerender(<Providers><DatePickerSheet {...base} /></Providers>);
  expect(screen.queryByTestId('backfill-summary')).toBeNull();
  expect(screen.queryByText('餐次')).toBeNull();
});

test('全部待处理选中背景及语义跟随值，触控至少 48dp，减少动态效果无动画', async () => {
  const spring = jest.spyOn(Animated, 'spring');
  const options = [{ key: 'all', label: '全部' }, { key: 'pending', label: '待处理' }];
  const change = jest.fn();
  const view = await render(<Providers><SegmentedControl options={options} value="all" onChange={change} /></Providers>);
  const all = screen.getByRole('button', { name: '全部' });
  expect(all).toBeSelected();
  expect(StyleSheet.flatten(all.props.style)).toMatchObject({ minHeight: 48, backgroundColor: '#FFFFFF' });
  await fireEvent.press(screen.getByRole('button', { name: '待处理' }));
  expect(change).toHaveBeenCalledWith('pending');
  await view.rerender(<Providers><SegmentedControl options={options} value="pending" onChange={change} /></Providers>);
  expect(screen.getByRole('button', { name: '待处理' })).toBeSelected();
  expect(screen.getByRole('button', { name: '全部' })).not.toBeSelected();
  expect(spring).not.toHaveBeenCalled();
});

test('空态保持图标标题说明顺序和无障碍标题，不增加入口', async () => {
  await render(<Providers><EmptyState icon="records" title="从记录一餐开始" body="照片和营养估算会保存在这里。" /></Providers>);
  const empty = screen.getByTestId('empty-state');
  expect(empty.children).toHaveLength(3);
  expect(within(empty).getByTestId('empty-state-icon')).toBeTruthy();
  expect(within(empty).getByRole('header', { name: '从记录一餐开始' })).toBeTruthy();
  expect(within(empty).queryAllByRole('button')).toHaveLength(0);
});

test.each([true, false])('数字首帧及重进页面直接显示真实值 reduceMotion=%s', async reduceMotion => {
  mockReduceMotion = reduceMotion;
  const timing = jest.spyOn(Animated, 'timing');
  const view = await render(<Providers><NumberText testID="number" value={125} /></Providers>);
  expect(screen.getByTestId('number')).toHaveTextContent('125');
  expect(StyleSheet.flatten(screen.getByTestId('number').props.style).fontVariant).toEqual(['tabular-nums']);
  await view.rerender(<Providers><NumberText testID="number" value={480} /></Providers>);
  expect(screen.getByTestId('number')).toHaveTextContent('480');
  await view.rerender(<Providers><NumberText key="new-page" testID="number" value={480} /></Providers>);
  expect(screen.getByTestId('number')).toHaveTextContent('480');
  await view.rerender(<Providers><NumberText testID="number" value={null} /></Providers>);
  expect(screen.getByTestId('number')).toHaveTextContent('—');
  expect(timing).not.toHaveBeenCalled();
});

test('不确定进度在减少动态效果时不启动动画', async () => {
  const loop = jest.spyOn(Animated, 'loop');
  await render(<Providers><StepProgress steps={[{ key: 'ai', label: '正在识别', state: 'active' }]} progress={null} /></Providers>);
  await act(async () => {});
  expect(loop).not.toHaveBeenCalled();
});
