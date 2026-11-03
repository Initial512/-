const { withAndroidStyles } = require('expo/config-plugins');
const startup = require('../assets/brand/startup.json');

// Runs after expo-splash-screen, in the generated Android project only.
function applyStartupTheme(xml) {
  for (const style of xml.resources.style ?? []) {
    const name = style.$.name;
    if (name !== 'AppTheme' && name !== 'Theme.App.SplashScreen') continue;
    const values = { 'android:windowBackground': startup.backgroundColor };
    if (name === 'Theme.App.SplashScreen') Object.assign(values, {
      'android:statusBarColor': startup.backgroundColor,
      'android:navigationBarColor': startup.backgroundColor,
      'android:windowLightStatusBar': 'true',
      'android:windowLightNavigationBar': 'true',
      windowSplashScreenIconBackgroundColor: '@android:color/transparent',
    });
    style.item = [
      ...(style.item ?? []).filter((item) => !(item.$.name in values)),
      ...Object.entries(values).map(([key, value]) => ({ $: { name: key }, _: value })),
    ];
  }
  return xml;
}

module.exports = (config) => withAndroidStyles(config, (mod) => {
  mod.modResults = applyStartupTheme(mod.modResults);
  return mod;
});
module.exports.applyStartupTheme = applyStartupTheme;
