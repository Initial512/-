/**
 * R1 饮食记录（W1-06）的纯展示模型：每行的状态文字、待处理筛选、一天的小结。
 * 只读已有数据；未知营养写「待估算」，部分估算不叫完整摄入。
 */
import type { DashboardData, DashboardMeal } from '../../domain/dashboard/dashboard.ts';
import { formatClock, timeSourceLabel } from '../../domain/time/display.ts';
import { describeMealStatus, NO_RECOGNITION, type MealStatusView } from '../meals/mealStatus.ts';

export interface RecordRow {
  id: string;
  time: string;
  timeSource: { label: string; warn: boolean };
  status: MealStatusView;
  photoPath: string | null;
  names: string[];
}

export function buildRecordRows(meals: DashboardMeal[], ctx: { hasKey: boolean | null; keyPaused: boolean }): RecordRow[] {
  return [...meals].sort((a, b) => a.capturedAt - b.capturedAt).map((m) => ({
    id: m.id,
    time: formatClock(m.capturedAt, m.tzOffset),
    timeSource: timeSourceLabel(m.captureSource),
    status: describeMealStatus({ status: m.status, recognition: m.recognition ?? NO_RECOGNITION, hasNutrition: !!m.nutrition,
      partial: m.incomplete && !!m.nutrition, photoAvailable: m.photoAvailable ?? !!m.photoPath, hasKey: ctx.hasKey, keyPaused: ctx.keyPaused }),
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
  if (!data.total) return `${n} · 营养待估算`;
  const kcal = `约 ${Math.round(data.total.kcal)} kcal`;
  return data.incompleteCount ? `${n} · 部分估算 · ${kcal}` : `${n} · ${kcal}`;
}
