/** kg / m². Missing, non-finite and non-positive measurements remain unknown. */
export function calculateBmi(weightKg: number | null | undefined, heightCm: number | null | undefined): number | null {
  if (weightKg == null || heightCm == null || !Number.isFinite(weightKg) || !Number.isFinite(heightCm) || weightKg <= 0 || heightCm <= 0) return null;
  const bmi = weightKg / (heightCm / 100) ** 2;
  return Number.isFinite(bmi) ? bmi : null;
}
