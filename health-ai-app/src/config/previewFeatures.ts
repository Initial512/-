/** Preview surfaces never ship in a release build. No persisted or environment override. */
export const previewFeaturesFor = (development: boolean) => ({ weightTrend: development });
export const PREVIEW_FEATURES = previewFeaturesFor(typeof __DEV__ !== 'undefined' && __DEV__);
export const canOpenWeightTrend = (enabled: boolean) => enabled;
