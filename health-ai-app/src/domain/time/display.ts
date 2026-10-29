/**
 * 时间显示（纯函数）。按记录自己保存的时区偏移显示，不用设备当前时区重算。
 */
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function localParts(utcMs: number, tzOffsetMin: number) {
  const d = new Date(utcMs + tzOffsetMin * 60_000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), wd: d.getUTCDay() };
}

/** 12:31 */
export function formatClock(utcMs: number, tzOffsetMin: number): string {
  const p = localParts(utcMs, tzOffsetMin);
  return `${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')}`;
}

/** 10月28日 12:31（实际时刻，不是统计日） */
export function formatDateTime(utcMs: number, tzOffsetMin: number): string {
  const p = localParts(utcMs, tzOffsetMin);
  return `${p.m}月${p.d}日 ${formatClock(utcMs, tzOffsetMin)}`;
}

/** 'YYYY-MM-DD' → { y, m, d } ；格式不对时抛错 */
export function parseIsoDate(date: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error('日期格式应为 YYYY-MM-DD');
  const y = Number(match[1]); const m = Number(match[2]); const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) throw new Error('日期不存在');
  return { y, m, d };
}

export function weekdayOf(date: string): string {
  const { y, m, d } = parseIsoDate(date);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

/** 10月28日 周三 */
export function formatDayLabel(date: string): string {
  const { m, d } = parseIsoDate(date);
  return `${m}月${d}日 周${weekdayOf(date)}`;
}

/** 10月28日 */
export function formatMonthDay(date: string): string {
  const { m, d } = parseIsoDate(date);
  return `${m}月${d}日`;
}

/** 统计日加减天数（按日历日，不受夏令时影响） */
export function addDays(date: string, days: number): string {
  const { y, m, d } = parseIsoDate(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** 以 date 所在周（周一开始）的 7 天 */
export function weekOf(date: string): string[] {
  const { y, m, d } = parseIsoDate(date);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const monday = addDays(date, -((wd + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** 某月的日历格：周一开始，前面用 null 补齐 */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => addDays(first, i))];
}

/** 记录时间的来源标签（技术设计 v1.1 §6.1 第 8 条在 v4 之前的过渡写法：只能从 capture_source 推出） */
export function timeSourceLabel(captureSource: string | null | undefined): { label: string; warn: boolean } {
  if (captureSource === 'library') return { label: '可能是导入时间', warn: true };
  if (captureSource === 'camera') return { label: '拍照时间', warn: false };
  return { label: '记录时间', warn: false };
}
