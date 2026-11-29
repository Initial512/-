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

/**
 * 设置页入口。只列出已有页面的功能：提醒（M4）、数据与隐私（M6/M7）、使用帮助上线时，
 * 先实现页面，再在这里和 App.tsx 的 ME_ROUTES 各加一项（漏加 ME_ROUTES 会编译报错）。
 */
export type MeRow = 'health' | 'privacy' | 'terms' | 'permissions' | 'about' | 'internal';

export function meRows(internal: boolean): MeRow[] {
  return ['health', 'privacy', 'terms', 'permissions', 'about', ...(internal ? ['internal' as const] : [])];
}
