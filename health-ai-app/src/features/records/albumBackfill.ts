import { parseIsoDate } from '../../domain/time/display.ts';

// 本地代表时间均在 04:00 日界之后，且与 recordsModel.mealPeriod 的分组一致。
export const BACKFILL_TIMES = { 早餐: '08:00', 午餐: '12:00', 晚餐: '18:30', 加餐: '15:00' } as const;
export type BackfillSlot = keyof typeof BACKFILL_TIMES;

export function earliestUseDate(recordDates: readonly string[], today: string): string {
  return recordDates.reduce((earliest, date) => date < earliest ? date : earliest, today);
}

export function clampBackfillDate(date: string, minDate: string, today: string): string {
  return date > today ? today : date < minDate ? minDate : date;
}

export function backfillCapturedAt(date: string, slot: BackfillSlot, tzOffsetMin: number): number {
  const { y, m, d } = parseIsoDate(date);
  const [hour, minute] = BACKFILL_TIMES[slot].split(':').map(Number);
  return Date.UTC(y, m - 1, d, hour, minute) - tzOffsetMin * 60_000;
}
