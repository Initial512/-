/**
 * R1 饮食记录（W1-06）的纯展示模型：每行的状态文字、待处理筛选、一天的小结。
 * 只读已有数据；旧记录缺营养时提示缺少营养估算，不写 0。
 */
import type { DashboardMeal } from '../../domain/dashboard/dashboard.ts';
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

/** 餐次划分已下沉到 domain/meals/period.ts；这里转出，界面层的导入不变。 */
export { mealPeriod, periodOf } from '../../domain/meals/period.ts';
