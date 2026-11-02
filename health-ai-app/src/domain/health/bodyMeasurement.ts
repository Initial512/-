/** Presentation/input precision only; never migrate stored measurements. */
export function roundWeightKg(value: number): number {
  return Math.round(value * 2) / 2;
}
export function formatWeightKg(value: number): string {
  return roundWeightKg(value).toFixed(1);
}
