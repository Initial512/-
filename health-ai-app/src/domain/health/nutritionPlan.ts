/** Offline reference estimates. Scientific sources and product limits: docs/nutrition-method.md. */
export const METHOD_VERSION = 'mifflin-pal-amdr-v2';
/** Historical confirmed plans keep their own snapshot; never recalculate them with a newer method. */
export const LEGACY_METHOD_VERSION_V1 = 'mifflin-pal-amdr-v1';
export const REVIEW_PERIOD_MS = 28 * 24 * 60 * 60 * 1000;
export const ACTIVITIES = { sedentary: 1.4, moderate: 1.6, active: 1.8, very_active: 2.0 } as const;
export const GOAL_LABELS = { maintain: '健康维持', lose: '合理减脂', gain: '合理增重' };
export interface HealthInput {
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  sex: 'male' | 'female' | 'not_applicable' | null;
  activity: keyof typeof ACTIVITIES | null;
  goal: keyof typeof GOAL_LABELS | null;
  /** default_adult is an app assumption for generic estimates, never a user declaration. */
  healthScope: 'default_adult' | 'general' | 'special' | 'unsure' | null;
}
export const emptyHealthInput = (): HealthInput => ({ age: null, heightCm: null, weightKg: null, sex: null, activity: null, goal: 'maintain', healthScope: 'default_adult' });
export type HealthErrors = Partial<Record<keyof HealthInput, string>>;
export type BmiBand = 'underweight' | 'normal' | 'overweight' | 'obese';
export type SafetyAdjustment = 'kcal_floor' | 'bmi_floor';
/** v1 snapshot shape, as stored in calculation_json of historical plans. */
export interface LegacyPlanEstimateV1 {
  methodVersion: string; input: HealthInput; restingKcal: number; activityFactor: number;
  maintenanceKcal: number; goalFactor: number; kcal: number; protein: number; fat: number; carbs: number;
}
export interface PlanEstimate extends LegacyPlanEstimateV1 {
  bmi: number; bmiBand: BmiBand; goalDeltaKcal: number; expectedWeeklyChangeKg: number;
  safetyAdjustments: SafetyAdjustment[]; goalNote: string;
}
/** What a stored plan can yield: a current v2 estimate or an unchanged v1 snapshot. */
export type StoredPlanEstimate = PlanEstimate | LegacyPlanEstimateV1;
export type Assessment =
  | { kind: 'invalid' | 'incomplete'; errors: HealthErrors; reasons: string[] }
  | { kind: 'unsupported'; errors: HealthErrors; reasons: string[] }
  | { kind: 'eligible'; errors: HealthErrors; reasons: string[]; estimate: PlanEstimate };

const numberIn = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
const KCAL_PER_KG = 7700;
/** WS/T 428—2013 adult bands on the unrounded BMI. */
export const bmiBandOf = (bmi: number): BmiBand => bmi < 18.5 ? 'underweight' : bmi < 24 ? 'normal' : bmi < 28 ? 'overweight' : 'obese';
const OUT_OF_RANGE = '结果超出本版本保守范围，暂不提供个人目标，请咨询专业人员。';
const BMI_FLOOR_REFUSAL = '按 28 天计划估算，继续减脂可能使 BMI 低于 18.5，因此不生成减脂缺口；建议选择健康维持。';
const NO_DEFICIT_REFUSAL = '按安全下限调整后，可用热量缺口不足 100 kcal/天，本版本不生成减脂目标；建议选择健康维持。';
const GAIN_REFUSAL = '按《成人体重判定》（WS/T 428—2013），BMI 达到 24.0 已属超重，本版本不生成增重热量盈余；建议选择健康维持，或咨询专业人员评估增肌方案。';
function loseNote(band: BmiBand, adjustments: SafetyAdjustment[], actualDeficit: number): string {
  const base = band === 'normal'
    ? '你的 BMI 处于中国成人正常范围。已按温和缺口估算：每日最多约 300 kcal（不超过维持量的 15%），预计每周约减 0.2–0.3 kg。体重接近 BMI 18.5 时请改为健康维持。'
    : `按《成人体重判定》（WS/T 428—2013），你的 BMI 属于${band === 'obese' ? '肥胖（BMI≥28.0）' : '超重（24.0≤BMI<28.0）'}。已按每日最多约 500 kcal 缺口估算（不超过维持量的 20%），预计每周约减 0.3–0.5 kg。${band === 'obese' ? '建议同时咨询专业人员。' : ''}`;
  return adjustments.length ? `${base}已按安全下限调整，实际缺口约 ${Math.round(actualDeficit)} kcal/天。` : base;
}

export function assessHealth(input: HealthInput): Assessment {
  const errors: HealthErrors = {};
  if (input.age !== null && (!numberIn(input.age, 1, 120) || !Number.isInteger(input.age))) errors.age = '年龄需为 1–120 的整数（周岁）';
  if (input.heightCm !== null && !numberIn(input.heightCm, 100, 250)) errors.heightCm = '请检查身高。';
  if (input.weightKg !== null && !numberIn(input.weightKg, 25, 350)) errors.weightKg = '体重需为 25–350 kg';
  if (input.sex !== null && !['male', 'female', 'not_applicable'].includes(input.sex)) errors.sex = '请选择公式生理参数';
  if (input.activity !== null && !Object.hasOwn(ACTIVITIES, input.activity)) errors.activity = '请选择活动水平';
  if (input.goal !== null && !Object.hasOwn(GOAL_LABELS, input.goal)) errors.goal = '请选择目标';
  if (input.healthScope !== null && !['default_adult', 'general', 'special', 'unsure'].includes(input.healthScope)) errors.healthScope = '请选择适用情况';
  if (Object.keys(errors).length) return { kind: 'invalid', errors, reasons: ['请修正输入后保存。'] };
  const missing = (Object.keys(input) as (keyof HealthInput)[]).filter((k) => input[k] === null);
  if (missing.length) {
    for (const key of missing) errors[key] = '生成目标前请补充此项';
    return { kind: 'incomplete', errors, reasons: ['资料不完整，可保存草稿；不会生成目标。'] };
  }
  const reasons: string[] = [];
  if (input.age! < 19 || input.age! > 64) reasons.push('当前普通成人参考功能仅适用于 19–64 岁。');
  if (input.sex === 'not_applicable') reasons.push('所选研究公式的生理参数不适用，暂不估算。');
  if (input.healthScope === 'special' || input.healthScope === 'unsure' || input.healthScope === null) reasons.push('孕哺期、疾病营养治疗、进食障碍、特殊生理情况或适用性不确定时，请先咨询专业人员。');
  const bmi = input.weightKg! / (input.heightCm! / 100) ** 2;
  if (bmi < 18.5 || bmi >= 40) reasons.push('当前体重与身高超出本功能保守适用范围（BMI 18.5 至小于 40），请寻求个别评估；不据此推断体脂率。');
  if (input.goal === 'gain' && bmi >= 24) reasons.push(GAIN_REFUSAL);
  if (reasons.length) return { kind: 'unsupported', errors, reasons };
  const weightKg = input.weightKg!; const heightM = input.heightCm! / 100;
  const restingKcal = 10 * weightKg + 6.25 * input.heightCm! - 5 * input.age! + (input.sex === 'male' ? 5 : -161);
  const activityFactor = ACTIVITIES[input.activity!];
  const maintenanceKcal = restingKcal * activityFactor;
  const floorKcal = Math.max(input.sex === 'male' ? 1500 : 1200, restingKcal);
  const bmiBand = bmiBandOf(bmi);
  const safetyAdjustments: SafetyAdjustment[] = [];
  let kcal: number;
  if (input.goal === 'lose') {
    // Product policy, not a prescription: mild deficit for normal BMI, standard deficit for overweight/obese.
    const baseDeficit = bmiBand === 'normal' ? 300 : 500;
    const pctCap = (bmiBand === 'normal' ? 0.15 : 0.2) * maintenanceKcal;
    // 28-day projection must not cross BMI 18.5.
    const bmiCap = Math.max(0, weightKg - 18.5 * heightM ** 2) * KCAL_PER_KG / 28;
    const deficit = Math.min(baseDeficit, pctCap, bmiCap);
    const bmiLimited = bmiCap < baseDeficit && bmiCap < pctCap;
    if (deficit < 100) return { kind: 'unsupported', errors, reasons: [bmiLimited ? BMI_FLOOR_REFUSAL : NO_DEFICIT_REFUSAL] };
    if (bmiLimited) safetyAdjustments.push('bmi_floor');
    let target = maintenanceKcal - deficit;
    if (target < floorKcal) { target = floorKcal; safetyAdjustments.push('kcal_floor'); }
    if (maintenanceKcal - target < 100) return { kind: 'unsupported', errors, reasons: [NO_DEFICIT_REFUSAL] };
    // Round up so rounding never pushes the target below the floor.
    kcal = Math.ceil(target / 10) * 10;
  } else {
    const target = input.goal === 'gain' ? maintenanceKcal + 300 : maintenanceKcal;
    if (!Number.isFinite(target) || target < floorKcal || target > 4000) return { kind: 'unsupported', errors, reasons: [OUT_OF_RANGE] };
    kcal = Math.round(target / 10) * 10;
  }
  if (!Number.isFinite(kcal) || kcal > 4000) return { kind: 'unsupported', errors, reasons: [OUT_OF_RANGE] };
  const goalDeltaKcal = kcal - maintenanceKcal;
  return { kind: 'eligible', errors, reasons: [], estimate: {
    methodVersion: METHOD_VERSION, input: { ...input }, restingKcal, activityFactor, maintenanceKcal, goalFactor: kcal / maintenanceKcal,
    kcal, protein: round1(kcal * 0.2 / 4), fat: round1(kcal * 0.3 / 9), carbs: round1(kcal * 0.5 / 4),
    bmi, bmiBand, goalDeltaKcal, expectedWeeklyChangeKg: round2(goalDeltaKcal * 7 / KCAL_PER_KG), safetyAdjustments,
    goalNote: input.goal === 'lose' ? loseNote(bmiBand, safetyAdjustments, -goalDeltaKcal) : '',
  } };
}

export function needsNutritionPlanConfirmation(profileRevision: number | null | undefined, planProfileRevision: number | null | undefined): boolean {
  return typeof profileRevision === 'number' && typeof planProfileRevision === 'number' && profileRevision > planProfileRevision;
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
