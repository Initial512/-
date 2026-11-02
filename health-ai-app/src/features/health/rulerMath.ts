import { formatWeightKg } from '../../domain/health/bodyMeasurement.ts';
/** Ruler geometry with a measurement-specific step. */
export const RULER_SPACING = 12;
export function clampRulerValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}
export function rulerValueToOffset(value: number, min: number, max: number, step = 0.5): number {
  return (clampRulerValue(value, min, max) - min) / step * RULER_SPACING;
}
export function rulerOffsetToValue(offset: number, min: number, max: number, step = 0.5): number {
  return Number((Math.round(clampRulerValue(min + offset / RULER_SPACING * step, min, max) / step) * step).toFixed(1));
}

/** Display only. Invalid/empty drafts and the original editable string are preserved. */
export function formatBodyMeasurement(value: string, precision: 0 | 1 = 1): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const number = Number(value);
  return Number.isFinite(number) ? (precision === 0 ? number.toFixed(0) : formatWeightKg(number)) : value;
}

/** Tick labels omit .0; this never formats the editable measurement. */
export function formatRulerLabel(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Bounds include the fade area: a scrim must never hide a partially clipped label. */
export function isRulerLabelVisible(center: number, labelWidth: number, viewportWidth: number): boolean {
  return Number.isFinite(center) && Number.isFinite(labelWidth) && Number.isFinite(viewportWidth)
    && labelWidth > 0 && viewportWidth > 0
    && center - labelWidth / 2 >= 0 && center + labelWidth / 2 <= viewportWidth;
}
