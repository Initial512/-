/**
 * R1 饮食记录（W1-06）的纯展示模型：每行的状态文字、待处理筛选、一天的小结。
 * 只读已有数据；旧记录缺营养时提示缺少营养估算，不写 0。
 */
import type { DashboardData, DashboardMeal } from '../../domain/dashboard/dashboard.ts';
import { formatClock, timeSourceLabel } from '../../domain/time/display.ts';
import { describeMealStatus, NO_RECOGNITION, type MealStatusView } from '../meals/mealStatus.ts';

export interface RecordRow {
  id: string;
  time: string;
  mealType: string | null;
  timeSource: { label: string; warn: boolean };
  status: MealStatusView;
  photoPath: string | null;
  names: string[];
}

export function buildRecordRows(meals: DashboardMeal[], ctx: { hasKey: boolean | null; keyPaused: boolean }): RecordRow[] {
  return [...meals].sort((a, b) => a.capturedAt - b.capturedAt).map((m) => ({
    id: m.id,
    mealType: m.mealType,
    time: formatClock(m.capturedAt, m.tzOffset),
    timeSource: timeSourceLabel(m.captureSource),
    status: describeMealStatus({ status: m.status, recognition: m.recognition ?? NO_RECOGNITION, hasNutrition: !!m.nutrition,
      photoAvailable: m.photoAvailable ?? !!m.photoPath, hasKey: ctx.hasKey, keyPaused: ctx.keyPaused, jobState: m.jobState }),
    photoPath: m.photoPath,
    names: m.names,
  }));
}

/** 「待处理」= 还没计入今日估算的记录（等待、识别中、失败、需要确认、待估算、不可靠）。 */
export function pendingRows(rows: RecordRow[]): RecordRow[] {
  return rows.filter((r) => !r.status.counted);
}

export function daySummary(data: DashboardData | null): string {
  if (!data || !data.meals.length) return '没有记录';
  const n = `${data.meals.length} 条`;
  if (!data.total) return `${n} · 缺少营养估算`;
  const kcal = `约 ${Math.round(data.total.kcal)} kcal`;
  return data.incompleteCount ? `${n} · 缺少营养估算 · ${kcal}` : `${n} · ${kcal}`;
}

/** 只按显示的本地记录时间分组；不写回 mealType，也不改变统计日。 */
export function mealPeriod(time: string): '早餐' | '午餐' | '晚餐' | '加餐' {
  const hour = Number(time.split(':')[0]);
  return hour >= 4 && hour < 11 ? '早餐' : hour >= 11 && hour < 14 ? '午餐' : hour >= 17 && hour < 21 ? '晚餐' : '加餐';
}

/** 优先使用用户选择的餐次；旧记录或未知值按本地时间分组。 */
export function periodOf(mealType: string | null | undefined, time: string): ReturnType<typeof mealPeriod> {
  return mealType === '早餐' || mealType === '午餐' || mealType === '晚餐' || mealType === '加餐'
    ? mealType : mealPeriod(time);
}
