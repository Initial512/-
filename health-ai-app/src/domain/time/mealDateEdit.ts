import { formatClock, parseIsoDate } from './display.ts';
import { computeStatisticsDate } from './statisticsDate.ts';

export class MealDateEditError extends Error {
  readonly code: 'invalid' | 'range' | 'future_time';
  constructor(code: 'invalid' | 'range' | 'future_time', message: string) {
    super(message);
    this.code = code;
    this.name = 'MealDateEditError';
  }
}

export function assertMealTimeReached(
  capturedAtUtc: number, now: number, tzOffsetMin: number, action: 'dateEdit' | 'backfill',
): void {
  if (capturedAtUtc <= now) return;
  const clock = formatClock(capturedAtUtc, tzOffsetMin);
  throw new MealDateEditError('future_time', action === 'dateEdit'
    ? `这一餐原来的时间 ${clock} 还没到，暂时不能改到这一天`
    : `这一餐的时间 ${clock} 还没到，暂时不能补记`);
}

export interface MealDateEditInput {
  capturedAtUtc: number;
  tzOffsetMin: number;
  selectedDate: string;
  minDate: string;
  today: string;
  now: number;
  dayCutoffHour?: number;
}

/** Edit a statistics day using the record's fixed offset and original local clock. */
export function computeMealDateEdit(i: MealDateEditInput): { capturedAtUtc: number; statisticsDate: string } {
  const cutoff = i.dayCutoffHour ?? 4;
  const p = parseIsoDate(i.selectedDate);
  parseIsoDate(i.minDate); parseIsoDate(i.today);
  if (!Number.isFinite(i.capturedAtUtc) || !Number.isFinite(i.now) || !Number.isInteger(i.tzOffsetMin)
    || Math.abs(i.tzOffsetMin) > 14 * 60 || !Number.isInteger(cutoff) || cutoff < 0 || cutoff > 23) {
    throw new MealDateEditError('invalid', '日期参数无效');
  }
  if (i.minDate > i.today || i.selectedDate < i.minDate || i.selectedDate > i.today) {
    throw new MealDateEditError('range', '日期超出可选范围');
  }
  const local = new Date(i.capturedAtUtc + i.tzOffsetMin * 60_000);
  if (!Number.isFinite(local.getTime())) throw new MealDateEditError('invalid', '记录时间无效');
  const capturedAtUtc = Date.UTC(p.y, p.m - 1, p.d + (local.getUTCHours() < cutoff ? 1 : 0),
    local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds(), local.getUTCMilliseconds()) - i.tzOffsetMin * 60_000;
  const statisticsDate = computeStatisticsDate(capturedAtUtc, i.tzOffsetMin, cutoff);
  if (statisticsDate !== i.selectedDate) throw new MealDateEditError('invalid', '统计日校验失败');
  assertMealTimeReached(capturedAtUtc, i.now, i.tzOffsetMin, 'dateEdit');
  return { capturedAtUtc, statisticsDate };
}
