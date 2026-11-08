import { currentTzOffsetMinutes } from './statisticsDate.ts';

type PhotoTime = { capturedAtUtc: number; captureTzOffsetMin: number };

/** EXIF without an offset is interpreted in the device's local timezone on the photo date. */
export function photoCaptureTime(
  now: number,
  localOffset: number,
  exif?: { DateTimeOriginal?: unknown; OffsetTimeOriginal?: unknown } | null,
): PhotoTime {
  const fallback = { capturedAtUtc: now, captureTzOffsetMin: localOffset };
  const original = exif?.DateTimeOriginal;
  const match = typeof original === 'string' && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(original.trim());
  if (!match) return fallback;

  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as [number, number, number, number, number, number];
  if (year < 1900) return fallback;
  const wallTime = Date.UTC(year, month - 1, day, hour, minute, second);
  const calendar = new Date(wallTime);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day
    || calendar.getUTCHours() !== hour || calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) return fallback;

  let captureTzOffsetMin: number;
  const rawOffset = exif?.OffsetTimeOriginal;
  if (rawOffset == null) {
    const local = new Date(year, month - 1, day, hour, minute, second);
    captureTzOffsetMin = currentTzOffsetMinutes(local);
    if (local.getTime() + captureTzOffsetMin * 60_000 !== wallTime) return fallback;
  } else {
    const offset = typeof rawOffset === 'string' && /^([+-])(\d{2}):(\d{2})$/.exec(rawOffset.trim());
    if (!offset || Number(offset[3]) >= 60) return fallback;
    const minutes = Number(offset[2]) * 60 + Number(offset[3]);
    if (minutes > 14 * 60) return fallback;
    captureTzOffsetMin = offset[1] === '-' ? -minutes : minutes;
  }

  const capturedAtUtc = wallTime - captureTzOffsetMin * 60_000;
  return capturedAtUtc <= now ? { capturedAtUtc, captureTzOffsetMin } : fallback;
}
