/** Read-only UI formatting. No persistence, aggregation, retries or nutrition generation. */
import type { DashboardMeal, Nutrients } from '../../domain/dashboard/dashboard.ts';
import { parseFoodRecognition } from '../../infrastructure/deepseek/foodRecognition.ts';
import type { MealListRow } from '../../infrastructure/persistence/mealRepository.ts';

export function recognitionFromRow(row?: MealListRow | null) {
  if (!row?.result_json || row.job_state !== 'completed') return null;
  const parsed = parseFoodRecognition(row.result_json);
  return parsed.ok ? parsed.value : null;
}
export function estimateText(n: Nutrients | null | undefined) {
  return n ? { value: `约 ${Math.round(n.kcal)}`, unit: 'kcal', range: `估算范围 ${Math.round(n.low)}–${Math.round(n.high)} kcal` }
    : { value: '待估算', unit: '', range: '营养待完善' };
}
/**
 * F-01（W1-01）：原 statusText(status, hasNutrition) 把任务 completed 一律写成「食物已识别」，不看图片是否可靠。
 * 已由 mealStatus.ts 的 describeMealStatus 取代；这里只保留营养数字、重试和文案格式化。
 */
export function retryAction(row: MealListRow | null, hasKey: boolean | null, pauseReason: string | null) {
  if (!row || !['queued', 'retry_wait', 'failed_final'].includes(row.job_state)) return 'none' as const;
  if (hasKey === null) return 'none' as const;
  if (!hasKey || pauseReason || ['auth', 'insufficient_balance', 'bad_request', 'invalid_params'].includes(row.last_error_class ?? '')) return 'diagnostics' as const;
  if (row.photo_status !== 'local_saved' || ['photo_missing', 'photo_unreadable', 'payload_too_large'].includes(row.last_error_class ?? '')) return 'retake' as const;
  return 'retry' as const;
}
export function mealTitle(meal?: DashboardMeal | null, row?: MealListRow | null) {
  return meal?.names.join('、') || recognitionFromRow(row)?.food_items.map(f => f.display_name).join('、') || '餐食照片';
}
export function errorCopy(kind: string | null | undefined) {
  const messages: Record<string, string> = { network: '网络请求未完成', timeout: '识别请求超时', auth: '请检查识别服务配置',
    insufficient_balance: '请检查识别账户额度', photo_missing: '本机照片暂不可用', photo_unreadable: '照片暂时无法读取',
    response_parse: '识别结果暂时无法可靠解析', rate_limited: '服务繁忙，请稍后再试', server: '识别服务暂时不可用',
    bad_request: '当前识别配置需要检查', invalid_params: '当前识别配置需要检查', payload_too_large: '照片暂时无法处理' };
  return messages[kind ?? ''] ?? '本次识别未完成，请稍后重试';
}
