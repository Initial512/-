import { calculateBmi, classifyBmi } from './bmi.ts';
import { roundWeightKg } from './bodyMeasurement.ts';
import { parseHealthNumber, type HealthInput } from './nutritionPlan.ts';
export const BODY_METRIC_VERSION = 'bmi-cn-wst428-v1';
export const DAILY_ACTIVITY_LABELS = { sedentary:'久坐为主', moderate:'经常走动', active:'活动较多', very_active:'高强度体力活动' } as const;
export const EXERCISE_LABELS = { none: '基本不运动', one_two: '每周 1–2 次', three_four: '每周 3–4 次', five_plus: '每周 5 次及以上' } as const;
/** 产品只填写年龄；不存生日，也不从生日推算年龄。 */
export interface ProfileDetails {
  exerciseFrequency: keyof typeof EXERCISE_LABELS | null;
  measuredBodyFatPercent: number | null;
}
export const emptyProfileDetails = (): ProfileDetails => ({ exerciseFrequency: null, measuredBodyFatPercent: null });
/** 只保留声明的字段：旧版本存下的 birthDate 等多余键在读取时丢弃。 */
export function pickProfileDetails(value: unknown): ProfileDetails | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<Record<keyof ProfileDetails, unknown>>;
  return { exerciseFrequency: (v.exerciseFrequency ?? null) as ProfileDetails['exerciseFrequency'], measuredBodyFatPercent: (v.measuredBodyFatPercent ?? null) as number | null };
}
export function validateProfileDetails(details: ProfileDetails): boolean {
  if (details.exerciseFrequency !== null && !Object.hasOwn(EXERCISE_LABELS,details.exerciseFrequency)) return false;
  const fat=details.measuredBodyFatPercent;
  return fat === null || (typeof fat==='number' && Number.isFinite(fat) && fat>=0 && fat<=100);
}
export function bodyMetrics(input: Pick<HealthInput,'heightCm'|'weightKg'|'age'|'healthScope'>) {
  const {heightCm:h,weightKg:w,age,healthScope}=input;
  if (h===null || w===null || !Number.isFinite(h) || !Number.isFinite(w) || h<100 || h>250 || w<25 || w>350 ||
      age===null || !Number.isInteger(age) || age<19 || age>64 || healthScope!=='general') return null;
  const bmi=calculateBmi(w,h)!;
  const category=classifyBmi(bmi)!.label;
  return {bmi,category,version:BODY_METRIC_VERSION};
}

export interface ProfileNumbers { age: string; heightCm: string; weightKg: string; bodyFat: string }
export function effectiveProfile(input: HealthInput, numbers: ProfileNumbers): HealthInput {
  // Explicit zero must reach integer-range validation.
  return { ...input, age:parseHealthNumber(numbers.age), heightCm:parseHeightInput(numbers.heightCm, input.heightCm), weightKg:parseWeightInput(numbers.weightKg, input.weightKg) };
}

/** Keep untouched legacy precision; round only a user-supplied height draft. */
export function parseHeightInput(value: string, original: number | null = null): number | null {
  if (original !== null && value === String(original)) return original;
  const parsed = parseHealthNumber(value);
  return parsed === null ? null : Math.round(parsed);
}

/** Preserve untouched legacy values; normalize only a user-supplied weight draft. */
export function parseWeightInput(value: string, original: number | null = null): number | null {
  if (original !== null && value === String(original)) return original;
  const parsed = parseHealthNumber(value);
  return parsed === null ? null : roundWeightKg(parsed);
}
