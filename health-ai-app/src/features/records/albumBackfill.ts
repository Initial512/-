import { addDays, formatClock, parseIsoDate } from '../../domain/time/display.ts';
import { computeStatisticsDate } from '../../domain/time/statisticsDate.ts';
import { periodOf } from '../../domain/meals/period.ts';

// 本地代表时间均在 04:00 日界之后，且与 recordsModel.mealPeriod 的分组一致。
export const BACKFILL_TIMES = { 早餐: '08:00', 午餐: '12:00', 晚餐: '18:30', 加餐: '15:00' } as const;
export type BackfillSlot = keyof typeof BACKFILL_TIMES;

export function earliestUseDate(recordDates: readonly string[], today: string): string {
  return recordDates.reduce((earliest, date) => date < earliest ? date : earliest, today);
}

/** 补记 / 修改日期的保底天数：今天为第 0 天，至少能选到今天减 7 天。 */
export const SELECTABLE_FLOOR_DAYS = 7;

/**
 * 补记与修改日期共用的最早可选日。
 * 来源：计划 created_at / confirmed_at / effective_at、健康档案 updated_at（UTC 毫秒，按本地统计日换算，NULL 忽略）
 * 与饮食记录统计日，取最早者（都没有取今天）；再与「今天减 7 天」比较取更早者。未来日期由调用方禁用。
 */
export function selectableMinDate(input: {
  sourceTimestamps: readonly (number | null | undefined)[]; recordDates: readonly string[]; today: string; tzOffsetMin: number;
}): string {
  const sourceDates = input.sourceTimestamps
    .filter((ts): ts is number => typeof ts === 'number' && Number.isFinite(ts))
    .map((ts) => computeStatisticsDate(ts, input.tzOffsetMin));
  const earliestSource = earliestUseDate([...sourceDates, ...input.recordDates], input.today);
  const floor = addDays(input.today, -SELECTABLE_FLOOR_DAYS);
  return earliestSource < floor ? earliestSource : floor;
}

export function clampBackfillDate(date: string, minDate: string, today: string): string {
  return date > today ? today : date < minDate ? minDate : date;
}

export function backfillCapturedAt(date: string, slot: BackfillSlot, tzOffsetMin: number): number {
  const { y, m, d } = parseIsoDate(date);
  const [hour, minute] = BACKFILL_TIMES[slot].split(':').map(Number);
  return Date.UTC(y, m - 1, d, hour, minute) - tzOffsetMin * 60_000;
}

/**
 * 重新拍摄：新记录沿用被替代记录的统计日与餐次，与补记 / 修改日期写同一组字段（captured_at_utc、statistics_date、meal_type）。
 * 在当前时区下原拍摄时刻仍落在原统计日时直接沿用原时刻；否则按补记方式取原统计日该餐次的代表时间。
 * mealType 只在仅靠时刻推不出原餐次（原记录手动选过餐次或时区变化）时给出，交给 setMealType 写入。
 */
export function retakePlacement(old: {
  captured_at_utc: number; local_tz_offset_min?: number; statistics_date: string; meal_type?: string | null;
}, tzOffsetMin: number): { capturedAtUtc: number; mealType: BackfillSlot | null } {
  const slot = periodOf(old.meal_type, formatClock(old.captured_at_utc, old.local_tz_offset_min ?? tzOffsetMin));
  const capturedAtUtc = computeStatisticsDate(old.captured_at_utc, tzOffsetMin) === old.statistics_date
    ? old.captured_at_utc : backfillCapturedAt(old.statistics_date, slot, tzOffsetMin);
  return { capturedAtUtc, mealType: old.meal_type || periodOf(null, formatClock(capturedAtUtc, tzOffsetMin)) !== slot ? slot : null };
}

/** 重新拍摄预览页提示用：新记录将落到的「统计日 餐次」，与 retakePlacement 的结果一致。 */
export function retakeLabel(old: Parameters<typeof retakePlacement>[0], tzOffsetMin: number): string {
  const placed = retakePlacement(old, tzOffsetMin);
  const slot = placed.mealType ?? periodOf(null, formatClock(placed.capturedAtUtc, tzOffsetMin));
  return `${computeStatisticsDate(placed.capturedAtUtc, tzOffsetMin)} ${slot}`;
}
