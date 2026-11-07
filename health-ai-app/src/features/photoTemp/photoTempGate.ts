/**
 * 开发隔离开关：只有 __DEV__ 且显式打开 EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE 才可用。
 * 生产包中 __DEV__ 为 false，且 metro.config.js 会把原型页替换为空桩。
 * 这是本项目唯一允许使用 __DEV__ 的例外：C2-3-2b.2 原型明确要求仅开发环境可用。
 */
declare const __DEV__: boolean;

export function isPhotoTempPrototypeEnabled(): boolean {
  return __DEV__ === true && process.env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE === 'true';
}
