/** kg / m². Missing, non-finite and non-positive measurements remain unknown. */
export function calculateBmi(weightKg: number | null | undefined, heightCm: number | null | undefined): number | null {
  if (weightKg == null || heightCm == null || !Number.isFinite(weightKg) || !Number.isFinite(heightCm) || weightKg <= 0 || heightCm <= 0) return null;
  const bmi = weightKg / (heightCm / 100) ** 2;
  return Number.isFinite(bmi) ? bmi : null;
}

/** WS/T 428：中国成人 BMI 分类；使用原始 BMI，不先四舍五入。 */
export const BMI_BANDS = [
  { label: '偏瘦', min: 15, max: 18.5, color: '#9C92F5', textColor: '#6556A6' },
  { label: '正常', min: 18.5, max: 24, color: '#4BD5BA', textColor: '#187863' },
  { label: '超重', min: 24, max: 28, color: '#FFBC68', textColor: '#B26A00' },
  { label: '肥胖', min: 28, max: 32, color: '#F58CA6', textColor: '#AE4264' },
] as const;
export function classifyBmi(bmi: number | null | undefined) {
  if (bmi == null || !Number.isFinite(bmi) || bmi <= 0) return null;
  return BMI_BANDS[bmi < 18.5 ? 0 : bmi < 24 ? 1 : bmi < 28 ? 2 : 3]!;
}
export function bmiPosition(bmi: number): number {
  return Math.max(0, Math.min(1, (bmi - 15) / (32 - 15)));
}
