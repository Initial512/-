import { unestimatedFoods } from '../../domain/recognition/foodRecognition.ts';
/** Read-only UI formatting. No persistence, aggregation, retries or nutrition generation. */
import type { DashboardMeal, Nutrients } from '../../domain/dashboard/dashboard.ts';
import { recognitionFromRow } from '../../application/recognitionResult.ts';
import type { MealDetailView } from '../../application/mealDetail.ts';
import { formatMealTitle } from '../../utils/foodDisplay.ts';

export { recognitionFromRow } from '../../application/recognitionResult.ts';
type MealListRow = NonNullable<MealDetailView['record']>;

export function estimateText(n: Nutrients | null | undefined) {
  return n ? { value: `约 ${Math.round(n.kcal)}`, unit: 'kcal' } : { value: '缺少营养估算', unit: '' };
}
/**
 * F-01（W1-01）：原 statusText(status, hasNutrition) 把任务 completed 一律写成「食物已识别」，不看图片是否可靠。
 * 已由 mealStatus.ts 的 describeMealStatus 取代；这里只保留营养数字、重试和文案格式化。
 */
export function retryAction(row: MealListRow | null, hasKey: boolean | null, pauseReason: string | null, managed = false) {
  if (!row || !['queued', 'retry_wait', 'failed_final'].includes(row.job_state)) return 'none' as const;
  if (hasKey === null) return 'none' as const;
  // 香港服务：只有未登录或登录失效需要去登录；额度、服务暂停、拒绝都由用户稍后重试，没有本机 Key 可设置。
  const needsAccess = managed ? ['auth'] : ['auth', 'insufficient_balance', 'bad_request', 'transport_blocked', 'invalid_params'];
  if (!hasKey || pauseReason || needsAccess.includes(row.last_error_class ?? '')) return 'diagnostics' as const;
  if (row.photo_status !== 'local_saved' || ['photo_missing', 'photo_unreadable', 'payload_too_large'].includes(row.last_error_class ?? '')) return 'retake' as const;
  return 'retry' as const;
}
export function mealTitle(meal?: DashboardMeal | null, row?: MealListRow | null) {
  const recognition = recognitionFromRow(row);
  const names = recognition ? [...recognition.food_items, ...unestimatedFoods(recognition)].map(f => f.display_name) : [];
  return formatMealTitle(meal?.names ?? []) || formatMealTitle(names) || '餐食照片';
}
const MANAGED_ERROR_COPY: Record<string, string> = { auth: '登录已失效，请重新登录', insufficient_balance: '识别额度不足，请稍后再试',
  server: '识别服务暂不可用，请稍后重试', bad_request: '服务器未接受这次识别', invalid_params: '服务器未接受这次识别', rate_limited: '提交太频繁，请稍后再试' };
export function errorCopy(kind: string | null | undefined, managed = false) {
  if (managed && kind && MANAGED_ERROR_COPY[kind]) return MANAGED_ERROR_COPY[kind];
  const messages: Record<string, string> = { network: '网络请求未完成', timeout: '识别请求超时', auth: '请检查识别服务配置',
    insufficient_balance: '请检查识别账户额度', photo_missing: '本机照片暂不可用', photo_unreadable: '照片暂时无法读取',
    result_save: '识别结果未能保存到本机', response_parse: '识别结果暂时无法可靠解析', rate_limited: '服务繁忙，请稍后再试', server: '识别服务暂时不可用',
    bad_request: '当前识别配置需要检查', transport_blocked: '本机阻止发送，请求未发出，预留费用额度已退回', invalid_params: '当前识别配置需要检查', payload_too_large: '照片暂时无法处理' };
  return messages[kind ?? ''] ?? '本次识别未完成，请稍后重试';
}
