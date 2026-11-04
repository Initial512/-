import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateText, retryAction, recognitionFromRow, mealTitle, errorCopy } from '../src/features/meals/presentation.ts';
import { describeMealStatus, summarizeRecognition, type MealStatusInput } from '../src/features/meals/mealStatus.ts';
import type { MealListRow } from '../src/infrastructure/persistence/mealRepository.ts';

function record(changes: Partial<MealListRow> = {}): MealListRow {
  return { meal_id: 'meal', client_op_id: 'op', captured_at_utc: 1, statistics_date: '2026-10-27', meal_status: 'failed_final', revision: 1,
    photo_id: 'photo', relative_path: 'photos/a.jpg', photo_status: 'local_saved', byte_size: 100, job_id: 'job', job_state: 'failed_final',
    attempts: 3, next_attempt_at: null, last_error_class: 'network', last_error_message: null, last_http_status: null, model: null, finish_reason: null,
    prompt_tokens: null, completion_tokens: null, total_tokens: null, latency_ms: null, result_json: null, raw_content_excerpt: null, ...changes };
}
const candidate = { food_items: [{ display_name: '米饭', visual_evidence: '餐盘中的米饭', estimated_portion_g: 130, portion_lower_g: 100, portion_upper_g: 180,
  preparation: '熟', possible_hidden_ingredients: [], needs_user_confirmation: false }], shared_plate_or_portion_ambiguous: false,
  unreliable_image: false, uncertainty_notes: ['份量为视觉估计'] };

test('UI legacy record without a nutrition snapshot offers another recognition pass', () => {
  for (const n of [null, undefined]) assert.deepEqual(estimateText(n), { value: '缺少营养估算', unit: '' });
});
test('UI formats the stored point estimate without a calorie interval', () => {
  assert.deepEqual(estimateText({ kcal: 0, low: 0, high: 0, protein: 0, fat: 0, carbs: 0 }), { value: '约 0', unit: 'kcal' });
  assert.deepEqual(estimateText({ kcal: 427.4, low: 350.2, high: 539.9, protein: 20, fat: 12, carbs: 40 }), { value: '约 427', unit: 'kcal' });
});
// W1-01（F-01）：下面两条原来断言 statusText('completed', false) === '食物已识别'，那正是 F-01 缺陷本身
// （不看图片是否可靠）。改为断言 describeMealStatus：可靠结果才写「食物已识别」，营养另写；语义只加强，不放宽。
const statusOf = (status: string, changes: Partial<MealStatusInput> = {}) => describeMealStatus({ status,
  recognition: summarizeRecognition('completed', JSON.stringify(candidate)), hasNutrition: false,
  photoAvailable: true, hasKey: true, keyPaused: false, ...changes });
test('UI distinguishes completed recognition from nutrition availability', () => {
  assert.equal(statusOf('completed').line, '缺少营养估算');
  assert.equal(statusOf('completed').headline, '缺少营养估算');
  assert.equal(statusOf('completed', { hasNutrition: true }).line, '已估算');
  assert.equal(statusOf('completed', { hasNutrition: true }).headline, null);
});
test('UI preserves processing and failure states; old confirmation states offer another pass', () => {
  assert.match(statusOf('processing').line, /正在识别/);
  assert.match(statusOf('retry_wait').line, /等待重试/);
  assert.match(statusOf('failed_final').line, /识别未完成/);
  assert.match(statusOf('needs_confirmation').line, /缺少营养估算/);
  assert.match(statusOf('queued').line, /已保存/);
  for (const s of ['processing', 'retry_wait', 'failed_final', 'needs_confirmation', 'queued']) assert.equal(statusOf(s).counted, false);
});
test('UI 对待处理任务提供确认入口，对在途、完成或不存在的任务不提供', () => {
  assert.equal(retryAction(null, true, null), 'none');
  for (const state of ['processing', 'completed', 'cancelled'] as const)
    assert.equal(retryAction(record({ job_state: state }), true, null), 'none');
  for (const state of ['queued', 'retry_wait'] as const) assert.equal(retryAction(record({ job_state: state }), true, null), 'retry');
});
test('UI routes invalid key, quota and invalid configuration to existing diagnostics', () => {
  assert.equal(retryAction(record(), false, null), 'diagnostics');
  assert.equal(retryAction(record(), true, 'auth'), 'diagnostics');
  for (const kind of ['auth', 'insufficient_balance', 'bad_request', 'transport_blocked', 'invalid_params'])
    assert.equal(retryAction(record({ last_error_class: kind }), true, null), 'diagnostics');
});
test('UI directs missing/unreadable photo to existing retake, not billable retries', () => {
  assert.equal(retryAction(record({ photo_status: 'missing' }), true, null), 'retake');
  for (const kind of ['photo_missing', 'photo_unreadable', 'payload_too_large'])
    assert.equal(retryAction(record({ last_error_class: kind }), true, null), 'retake');
});
test('UI offers existing manual requeue for recoverable final jobs only', () => {
  for (const kind of ['network', 'timeout', 'server', 'unknown', 'response_parse'])
    assert.equal(retryAction(record({ last_error_class: kind }), true, null), 'retry');
});
test('UI rejects malformed recognition and keeps the last completed result during a newer failed job', () => {
  assert.equal(recognitionFromRow(record({ job_state: 'completed', result_json: '{' })), null);
  assert.equal(recognitionFromRow(record({ job_state: 'completed', result_json: JSON.stringify({ food_items: [{ display_name: '假结果' }] }) })), null);
  assert.equal(recognitionFromRow(record({ result_json: JSON.stringify(candidate) }))?.food_items[0]?.display_name, '米饭');
});
test('UI uses the existing validator for real completed food/portion evidence', () => {
  const r = record({ job_state: 'completed', result_json: JSON.stringify(candidate) });
  assert.equal(recognitionFromRow(r)?.food_items[0]?.display_name, '米饭');
  assert.equal(mealTitle(null, r), '米饭');
  assert.equal(mealTitle(null, null), '餐食照片');
});
test('UI errors use safe recovery copy rather than raw remote messages', () => {
  assert.equal(errorCopy('network'), '网络请求未完成');
  assert.equal(errorCopy('auth'), '请检查识别服务配置');
  assert.equal(errorCopy('transport_blocked'), '本机阻止发送，请求未发出，预留费用额度已退回');
  assert.equal(errorCopy('arbitrary-server-content'), '本次识别未完成，请稍后重试');
});

test('饮食展示按本地记录时间分组，不依赖已存的 mealType', async () => {
  const { mealPeriod } = await import('../src/features/records/recordsModel.ts');
  for (const [time, expected] of [['03:59','加餐'],['04:00','早餐'],['10:59','早餐'],['11:00','午餐'],['13:59','午餐'],['14:00','加餐'],['17:00','晚餐'],['20:59','晚餐'],['21:00','加餐']]) {
    assert.equal(mealPeriod(time!), expected);
  }
});
