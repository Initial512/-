/**
 * 统计日计算（PRD §6.3 默认设计：本地 04:00 为日界，可配置）。
 * capturedAtUtcMs：拍摄时刻（UTC 毫秒）；tzOffsetMinutes：本地相对 UTC 的偏移（东八区 = +480）。
 */
export function computeStatisticsDate(
  capturedAtUtcMs: number,
  tzOffsetMinutes: number,
  dayCutoffHour = 4,
): string {
  if (!Number.isFinite(capturedAtUtcMs)) throw new Error('capturedAt 无效');
  if (dayCutoffHour < 0 || dayCutoffHour > 23) throw new Error('日界小时超出范围');
  const local = new Date(capturedAtUtcMs + tzOffsetMinutes * 60_000 - dayCutoffHour * 3_600_000);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, '0');
  const d = String(local.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** JS Date#getTimezoneOffset 返回的是 UTC-本地，符号相反 */
export function currentTzOffsetMinutes(at: Date = new Date()): number {
  return -at.getTimezoneOffset();
}
