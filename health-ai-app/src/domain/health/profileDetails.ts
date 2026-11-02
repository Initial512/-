import { calculateBmi, classifyBmi } from './bmi.ts';
import { roundWeightKg } from './bodyMeasurement.ts';
import { parseHealthNumber, type HealthInput } from './nutritionPlan.ts';
export const BODY_METRIC_VERSION = 'bmi-cn-wst428-v1';
export const DAILY_ACTIVITY_LABELS = { sedentary:'久坐为主', moderate:'经常走动', active:'活动较多', very_active:'高强度体力活动' } as const;
export const EXERCISE_LABELS = { none: '基本不运动', one_two: '每周 1–2 次', three_four: '每周 3–4 次', five_plus: '每周 5 次及以上' } as const;
export interface ProfileDetails {
  birthDate: string | null;
  exerciseFrequency: keyof typeof EXERCISE_LABELS | null;
  measuredBodyFatPercent: number | null;
}
export const emptyProfileDetails = (): ProfileDetails => ({ birthDate: null, exerciseFrequency: null, measuredBodyFatPercent: null });
export function localDateKey(time: number): string {
  const d = new Date(time); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function daysInMonth(year: number, month: number): number { return new Date(year, month, 0).getDate(); }
export function validBirthDate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const [y,m,d] = value.split('-').map(Number) as [number,number,number];
  return y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y,m);
}
/** Local calendar age; a Feb 29 birthday advances on Mar 1 in non-leap years. */
export function ageOn(birthDate: string, today: string): number | null {
  if (!validBirthDate(birthDate,today)) return null;
  return Number(today.slice(0,4))-Number(birthDate.slice(0,4))-(today.slice(5)<birthDate.slice(5)?1:0);
}
export function validateProfileDetails(details: ProfileDetails, input: HealthInput, now: number): boolean {
  if (details.birthDate !== null) {
    const age=ageOn(details.birthDate,localDateKey(now));
    if (age === null || age > 120 || input.age !== (age === 0 ? null : age)) return false;
  }
  if (details.exerciseFrequency !== null && !Object.hasOwn(EXERCISE_LABELS,details.exerciseFrequency)) return false;
  const fat=details.measuredBodyFatPercent;
  return fat === null || (typeof fat==='number' && Number.isFinite(fat) && fat>=0 && fat<=100);
}
export function bodyMetrics(input: Pick<HealthInput,'heightCm'|'weightKg'|'age'|'healthScope'>) {
  const {heightCm:h,weightKg:w,age,healthScope}=input;
  if (h===null || w===null || !Number.isFinite(h) || !Number.isFinite(w) || h<100 || h>250 || w<25 || w>350 ||
      age===null || !Number.isInteger(age) || age<20 || age>64 || healthScope!=='general') return null;
  const bmi=calculateBmi(w,h)!;
  const category=classifyBmi(bmi)!.label;
  return {bmi,category,version:BODY_METRIC_VERSION};
}

export interface ProfileNumbers { age: string; heightCm: string; weightKg: string; bodyFat: string }
export function effectiveProfile(input: HealthInput, numbers: ProfileNumbers, birth: string, ageOnly: boolean, now: number): HealthInput {
  const age=ageOnly ? parseHealthNumber(numbers.age) : birth ? ageOn(birth,localDateKey(now)) : null;
  // Only a birthday-derived newborn age is missing; explicit zero must reach integer-range validation.
  return { ...input, age:!ageOnly && age===0?null:age, heightCm:parseHeightInput(numbers.heightCm, input.heightCm), weightKg:parseWeightInput(numbers.weightKg, input.weightKg) };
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
