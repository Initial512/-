/**
 * W1-05 / W1-14：入口跟着真实功能走（K4），以及内部测试版开关（实施计划第 7 节决定 4）。
 * 纯函数，可在 node:test 里测；没做好的功能一律不在入口表里。
 */

/** 只有值严格等于字符串 "true" 才算内部版；"TRUE"、"1"、" true"、布尔 true、未设置都算正式版。 */
export function parseInternalFlag(raw: unknown): boolean {
  return raw === 'true';
}

// 必须直接写 process.env.EXPO_PUBLIC_INTERNAL_BUILD，Expo 才会在打包时内联。
// eas.json：development 设为 "true"；preview 设为 "false"；其他配置不设即为关闭。
const INTERNAL_BUILD = parseInternalFlag(process.env.EXPO_PUBLIC_INTERNAL_BUILD);

export function isInternalBuild(): boolean {
  return INTERNAL_BUILD;
}

/** 执行层保护：调试操作在真正执行前再判断一次，正式版里即使被调用也不执行。 */
export function runInternalOnly<T>(internal: boolean, action: () => T, onBlocked?: () => void): T | undefined {
  if (!internal) { onBlocked?.(); return undefined; }
  return action();
}

/** 第一波里各功能是否真实可用。上线一个功能时只改这里，并补对应测试。 */
export interface FeatureAvailability {
  weightTrends: boolean;   // T1 / T2（第 2b 波）
  dailyReport: boolean;    // T4 / T5、首页日报行（第 5 波）
  reminders: boolean;      // M4（第 5 波）
  dataPrivacy: boolean;    // M6 / M7（第 6 波）
  mealTimeEdit: boolean;   // D5、D3「改餐次与时间」（第 2a 波）
  extraPhoto: boolean;     // D3「补拍」（第 7 波）
  portionEdit: boolean;    // D4（不进 MVP）
  help: boolean;           // 使用帮助（P1）
}

export const WAVE1_FEATURES: FeatureAvailability = Object.freeze({
  weightTrends: false, dailyReport: false, reminders: false, dataPrivacy: false,
  mealTimeEdit: false, extraPhoto: false, portionEdit: false, help: false,
});

export type DockSlot = 'trends' | 'camera' | 'records' | null;

/** 首页 dock 三个位置：左 / 中 / 右。体重上线前左边是 null（不渲染、不能点、没有读屏焦点，A2）。 */
export function homeDockSlots(f: FeatureAvailability): [DockSlot, DockSlot, DockSlot] {
  return [f.weightTrends ? 'trends' : null, 'camera', 'records'];
}

export type MeRow = 'aiKey' | 'health' | 'reminders' | 'data' | 'privacy' | 'help' | 'internal';

export function meRows(f: FeatureAvailability, internal: boolean): MeRow[] {
  return [
    'aiKey', 'health',
    ...(f.reminders ? ['reminders' as const] : []),
    ...(f.dataPrivacy ? ['data' as const] : []),
    'privacy',
    ...(f.help ? ['help' as const] : []),
    ...(internal ? ['internal' as const] : []),
  ];
}

export type MealMenuItem = 'fullPhoto' | 'extraPhoto' | 'mealTime' | 'reread' | 'aiKey' | 'delete';

/** D3 餐食更多：照片不可用时不放「查看完整照片」；补拍、改餐次做好前不显示。 */
export function mealMenuItems(f: FeatureAvailability, photoAvailable: boolean): MealMenuItem[] {
  return [
    ...(photoAvailable ? ['fullPhoto' as const] : []),
    ...(f.extraPhoto ? ['extraPhoto' as const] : []),
    ...(f.mealTimeEdit ? ['mealTime' as const] : []),
    'reread', 'aiKey', 'delete',
  ];
}

/** 首页条件行：「今日日报」只在日报可用且当天已生成时出现（K4）。 */
export function homeConditionRows(f: FeatureAvailability, s: { hasKey: boolean | null; keyPaused: boolean; todayReportReady: boolean }): ('dailyReport' | 'aiSetup')[] {
  return [
    ...(f.dailyReport && s.todayReportReady ? ['dailyReport' as const] : []),
    ...(s.hasKey !== null && (!s.hasKey || s.keyPaused) ? ['aiSetup' as const] : []),
  ];
}
