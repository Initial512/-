/** Offline reference estimates. Scientific sources and product limits: docs/nutrition-method.md. */
export const METHOD_VERSION = 'mifflin-pal-amdr-v1';
export const REVIEW_PERIOD_MS = 28 * 24 * 60 * 60 * 1000;
export const ACTIVITIES = { sedentary: 1.4, moderate: 1.6, active: 1.8, very_active: 2.0 } as const;
export const ACTIVITY_LABELS = { sedentary: '久坐 / 活动较少（1.4）', moderate: '日常中等活动（1.6）', active: '活动较多（1.8）', very_active: '高活动量（2.0）' };
export const GOAL_LABELS = { maintain: '健康维持', lose: '合理减脂', gain: '合理增重' };
export interface HealthInput {
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  sex: 'male' | 'female' | 'not_applicable' | null;
  activity: keyof typeof ACTIVITIES | null;
  goal: keyof typeof GOAL_LABELS | null;
  healthScope: 'general' | 'special' | 'unsure' | null;
}
export const emptyHealthInput = (): HealthInput => ({ age: null, heightCm: null, weightKg: null, sex: null, activity: null, goal: 'maintain', healthScope: null });
export type HealthErrors = Partial<Record<keyof HealthInput, string>>;
export interface PlanEstimate {
  methodVersion: string; input: HealthInput; restingKcal: number; activityFactor: number;
  maintenanceKcal: number; goalFactor: number; kcal: number; protein: number; fat: number; carbs: number;
}
export type Assessment =
  | { kind: 'invalid' | 'incomplete'; errors: HealthErrors; reasons: string[] }
  | { kind: 'unsupported'; errors: HealthErrors; reasons: string[] }
  | { kind: 'eligible'; errors: HealthErrors; reasons: string[]; estimate: PlanEstimate };

const numberIn = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const round1 = (v: number) => Math.round(v * 10) / 10;

export function assessHealth(input: HealthInput): Assessment {
  const errors: HealthErrors = {};
  if (input.age !== null && (!numberIn(input.age, 1, 120) || !Number.isInteger(input.age))) errors.age = '年龄需为 1–120 的整数（周岁）';
  if (input.heightCm !== null && !numberIn(input.heightCm, 100, 250)) errors.heightCm = '身高需为 100–250 cm';
  if (input.weightKg !== null && !numberIn(input.weightKg, 25, 350)) errors.weightKg = '体重需为 25–350 kg';
  if (input.sex !== null && !['male', 'female', 'not_applicable'].includes(input.sex)) errors.sex = '请选择公式生理参数';
  if (input.activity !== null && !Object.hasOwn(ACTIVITIES, input.activity)) errors.activity = '请选择活动水平';
  if (input.goal !== null && !Object.hasOwn(GOAL_LABELS, input.goal)) errors.goal = '请选择目标';
  if (input.healthScope !== null && !['general', 'special', 'unsure'].includes(input.healthScope)) errors.healthScope = '请选择适用情况';
  if (Object.keys(errors).length) return { kind: 'invalid', errors, reasons: ['请修正输入后保存。'] };
  const missing = (Object.keys(input) as (keyof HealthInput)[]).filter((k) => input[k] === null);
  if (missing.length) {
    for (const key of missing) errors[key] = '生成目标前请补充此项';
    return { kind: 'incomplete', errors, reasons: ['资料不完整，可保存草稿；不会生成目标。'] };
  }
  const reasons: string[] = [];
  if (input.age! < 19 || input.age! > 64) reasons.push('当前普通成人参考功能仅适用于 19–64 岁。');
  if (input.sex === 'not_applicable') reasons.push('所选研究公式的生理参数不适用，暂不估算。');
  if (input.healthScope !== 'general') reasons.push('孕哺期、疾病营养治疗、进食障碍、特殊生理情况或适用性不确定时，请先咨询专业人员。');
  const bmi = input.weightKg! / (input.heightCm! / 100) ** 2;
  if (bmi < 18.5 || bmi >= 40) reasons.push('当前体重与身高超出本功能保守适用范围（BMI 18.5 至小于 40），请寻求个别评估；不据此推断体脂率。');
  if (input.goal === 'lose' && bmi < 25) reasons.push('本版本不为 BMI 小于 25 的人生成减脂热量限制，可选择健康维持。');
  if (input.goal === 'gain' && bmi >= 25) reasons.push('本版本不为 BMI 达到 25 的人生成增重热量盈余，可选择健康维持。');
  if (reasons.length) return { kind: 'unsupported', errors, reasons };
  const restingKcal = 10 * input.weightKg! + 6.25 * input.heightCm! - 5 * input.age! + (input.sex === 'male' ? 5 : -161);
  const activityFactor = ACTIVITIES[input.activity!];
  const maintenanceKcal = restingKcal * activityFactor;
  // ±10% is a conservative product starting policy, not a clinical prescription.
  const goalFactor = input.goal === 'lose' ? 0.9 : input.goal === 'gain' ? 1.1 : 1;
  const kcal = Math.round(maintenanceKcal * goalFactor / 10) * 10;
  if (!Number.isFinite(kcal) || kcal < (input.sex === 'male' ? 1500 : 1200) || kcal < restingKcal || kcal > 4000) {
    return { kind: 'unsupported', errors, reasons: ['结果超出本版本保守范围，暂不提供个人目标，请咨询专业人员。'] };
  }
  return { kind: 'eligible', errors, reasons: [], estimate: {
    methodVersion: METHOD_VERSION, input: { ...input }, restingKcal, activityFactor, maintenanceKcal, goalFactor,
    kcal, protein: round1(kcal * 0.2 / 4), fat: round1(kcal * 0.3 / 9), carbs: round1(kcal * 0.5 / 4),
  } };
}

export function reviewStatus(confirmedAt: number, now: number): { dueAt: number; due: boolean; clockReversed: boolean } {
  if (!Number.isSafeInteger(confirmedAt) || !Number.isSafeInteger(now) || confirmedAt < 0 || now < 0) throw new Error('无效时间');
  const dueAt = confirmedAt + REVIEW_PERIOD_MS;
  return { dueAt, due: now >= dueAt, clockReversed: now < confirmedAt };
}

/** Empty is missing; reject exponent, units, signs and comma decimal instead of guessing. */
export function parseHealthNumber(text: string): number | null {
  const value = text.trim();
  if (!value) return null;
  return /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN;
}
