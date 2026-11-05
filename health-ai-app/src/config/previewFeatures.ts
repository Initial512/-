/** Preview surfaces never ship in a release build. No persisted or environment override. */
export const previewFeaturesFor = (development: boolean) => ({ weightTrend: development });
export const PREVIEW_FEATURES = previewFeaturesFor(typeof __DEV__ !== 'undefined' && __DEV__);
export const canOpenWeightTrend = (enabled: boolean) => enabled;

type WeightTrendBuilder = typeof import('../features/preview/mockWeightData.ts').buildWeightTrendData;
/**
 * 合成体重数据只给开发版预览用。release 包里 __DEV__ 被内联为 false，这段 require 被整段剔除，
 * mock 健康数据不进正式包（原来 App.tsx 顶层 import 会把它打进去，只是路由不可达）。
 */
export const devWeightTrendData: WeightTrendBuilder | null = typeof __DEV__ !== 'undefined' && __DEV__
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? (require('../features/preview/mockWeightData.ts') as { buildWeightTrendData: WeightTrendBuilder }).buildWeightTrendData
  : null;
