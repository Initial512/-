/** Presentation-only ruler geometry; never normalizes the existing text input. */
export const RULER_SPACING = 12;
export function clampRulerValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}
export function rulerValueToOffset(value: number, min: number, max: number): number {
  return (clampRulerValue(value, min, max) - min) * 10 * RULER_SPACING;
}
export function rulerOffsetToValue(offset: number, min: number, max: number): number {
  return Math.round(clampRulerValue(min + offset / RULER_SPACING / 10, min, max) * 10) / 10;
}
