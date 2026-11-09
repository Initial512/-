import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recognitionStatus, type RecognitionStatusInput } from '../src/features/meals/recognitionStatus.ts';
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const base: RecognitionStatusInput = { jobState: 'queued', mealStatus: 'queued', consentState: 'granted', consentMatches: true, remainingRequests: 3, hasKey: true, paused: false };

test('识别卡状态来自真实任务、Key 与授权', () => {
  const cases: [Partial<RecognitionStatusInput>, string][] = [
    [{ hasKey: false }, '等待设置 AI Key'], [{ hasKey: null }, 'AI 状态暂不可用'],
    [{ paused: true }, '识别已暂停'], [{ consentMatches: false }, '等待确认识别费用'],
    [{ consentState: 'pending' }, '等待确认识别费用'], [{ remainingRequests: 0 }, '等待确认识别费用'],
    [{}, '排队等待识别'], [{ jobState: 'processing' }, '正在识别'],
    [{ jobState: 'retry_wait' }, '等待重试'], [{ jobState: 'failed_final' }, '识别未完成'],
    [{ consentState: 'delivery_uncertain', jobState: 'failed_final' }, '请求送达状态不明'],
    [{ jobState: 'completed', appendReviewPending: true }, '识别完成，新增食物待确认'],
    [{ jobState: null, mealStatus: null }, '正在读取识别任务'], [{ jobState: 'cancelled' }, '任务已取消'],
  ];
  for (const [change, title] of cases) {
    const view = recognitionStatus({ ...base, ...change });
    assert.equal(view.title, title);
    assert.match(view.intake, /照片已保存不代表已计入摄入/);
    assert.equal(view.steps.length, 2);
  }
  assert.match(recognitionStatus({ ...base, counted: true }).intake, /已保留原有摄入估算/);
  assert.equal(recognitionStatus({ ...base, jobState: 'completed', counted: true }).intake, '已计入摄入估算。');
});

test('拍照、追加与详情共用不确定进度卡，旧固定进度与脉冲文案移除', () => {
  assert.match(source('features/meals/RecognitionStatusCard.tsx'), /progress=\{null\}/);
  assert.doesNotMatch(source('features/meals/MealResultScreen.tsx'), /progress=\{.*0\.(5|25)/);
  assert.match(source('features/meals/MealResultScreen.tsx'), /RecognitionStatusCard/);
  assert.doesNotMatch(source('features/meals/RecognitionProgressScreen.tsx'), /PulseDot/);
  assert.doesNotMatch(source('features/meals/MealCameraScreen.tsx'), /AI 正在识别这张照片|照片已保存，识别结果会更新到这餐/);
  assert.match(source('app/overlays/CameraOverlay.tsx'), /detail\?\.mealId === resultMealId/);
});

test('补记摘要限定在补记模式且使用原 Sheet footer', () => {
  const text = source('features/records/RecordsScreen.tsx');
  assert.match(text, /footer=\{<View/);
  assert.match(text, /backfill \? <Text testID="backfill-summary"/);
  assert.match(text, /formatMonthDay\(choice\)\} · \{slot\}/);
});

test('分段 radio 保留语义与 48dp 触控，切换尊重 reduceMotion', () => {
  assert.match(source('features/meals/MealResultScreen.tsx'), /accessibilityState=\{\{ checked: selected, disabled: savingIntake \}\}/);
  assert.match(source('features/meals/MealResultScreen.tsx'), /portionOption: \{ minWidth: 54, minHeight: 48/);
  assert.match(source('ui/oura/premium/SegmentedControl.tsx'), /segment: \{ flex: 1, minHeight: 48/);
  assert.match(source('ui/oura/premium/SegmentedControl.tsx'), /if \(reduceMotion \|\| segment === 0\)/);
});

test('首页与饮食页复用同一图标标题说明空态', () => {
  for (const path of ['features/dashboard/MoonlightHome.tsx', 'features/records/RecordsScreen.tsx']) assert.match(source(path), /<EmptyState icon="records" title=/);
  const text = source('ui/moonlight/Page.tsx');
  assert.match(text, /empty-state-icon/);
  assert.match(text, /accessibilityRole="header" style=\{\[t.title/);
});

test('数字直接使用真实值和等宽数字，状态动画遵守减少动态效果', () => {
  const number = source('ui/oura/Texture.tsx').split('export function BackgroundWash')[0]!;
  assert.match(number, /fontVariant: \['tabular-nums'\]/);
  assert.match(number, /format\(value\)/);
  assert.doesNotMatch(number, /Animated\.timing|useRef\(0\)|setDisplay/);
  assert.match(source('ui/oura/premium/StepProgress.tsx'), /if \(reduceMotion \|\| !active\)/);
});

test('操作危险组隔开，纠正 Sheet 保留 keyboardAware 与底部确认区', () => {
  const text = source('features/meals/MealResultScreen.tsx');
  assert.match(text, /testID="meal-danger-actions" style=\{\{ borderTopWidth: 1/);
  assert.match(text, /opaque keyboardAware footer=/);
  assert.match(source('ui/moonlight/Sheet.tsx'), /footer: \{.*borderTopWidth: StyleSheet.hairlineWidth/);
});
