const { AndroidConfig, withAndroidManifest, withSettingsGradle } = require('expo/config-plugins');

const DEVELOPMENT_PACKAGES = ['expo-dev-client', 'expo-dev-launcher', 'expo-dev-menu', 'expo-dev-menu-interface'];

function applyReleaseAutolinking(contents) {
  const anchor = /^([ \t]*)expoAutolinking\.useExpoModules\(\)[ \t]*$/m;
  if (!anchor.test(contents)) throw new Error('Expo Android autolinking security anchor is missing');
  const line = `expoAutolinking.exclude = ${JSON.stringify(DEVELOPMENT_PACKAGES)}`;
  if (contents.includes(line)) return contents;
  return contents.replace(anchor, (match, indent) => `${indent}${line}\n${match}`);
}

function applyReleaseManifest(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  application.$['android:usesCleartextTraffic'] = 'false';
  const main = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  main['intent-filter'] = (main['intent-filter'] ?? []).filter(filter =>
    !filter.category?.some(category => category.$['android:name'] === 'android.intent.category.BROWSABLE'));
  return manifest;
}

module.exports = config => {
  config = withSettingsGradle(config, mod => {
    mod.modResults.contents = applyReleaseAutolinking(mod.modResults.contents);
    return mod;
  });
  return withAndroidManifest(config, mod => {
    mod.modResults = applyReleaseManifest(mod.modResults);
    return mod;
  });
};
module.exports.applyReleaseManifest = applyReleaseManifest;
module.exports.applyReleaseAutolinking = applyReleaseAutolinking;
