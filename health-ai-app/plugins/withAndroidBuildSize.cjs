const { withGradleProperties } = require('expo/config-plugins');

/**
 * 包体：android/ 由 prebuild 生成且不进 Git，所以在这里改 gradle.properties，而不是直接改生成文件。
 * - 项目不渲染 GIF：关闭 React Native <Image> 的 GIF 解码。
 * - preview APK 只给真机分发：只打 arm64-v8a。development 保留全部 ABI，模拟器（x86_64）还能装。
 */
function applyBuildSize(properties, { preview }) {
  const set = (key, value) => {
    const existing = properties.find((item) => item.type === 'property' && item.key === key);
    if (existing) existing.value = value;
    else properties.push({ type: 'property', key, value });
  };
  set('expo.gif.enabled', 'false');
  if (preview) set('reactNativeArchitectures', 'arm64-v8a');
  return properties;
}

module.exports = (config) => withGradleProperties(config, (mod) => {
  const preview = process.env.EAS_BUILD_PROFILE === 'preview' || process.env.EAS_BUILD_PROFILE === 'single-request';
  mod.modResults = applyBuildSize(mod.modResults, { preview });
  return mod;
});
module.exports.applyBuildSize = applyBuildSize;
