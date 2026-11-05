if (process.env.EAS_BUILD_PROFILE === 'preview' && process.env.APP_VARIANT && process.env.APP_VARIANT !== 'preview') throw new Error('Preview cannot use an isolated APP_VARIANT');
const packageMetadata = require('./package.json');
const startup = require('./assets/brand/startup.json');
if (!Number.isSafeInteger(packageMetadata.androidVersionCode) || packageMetadata.androidVersionCode < 1) throw new Error('package.json must define a positive androidVersionCode');
module.exports = ({ config }) => {
  const test = process.env.EAS_BUILD_PROFILE === 'native-test' || process.env.APP_VARIANT === 'native-test';
  const versioned = {
    ...config,
    version: packageMetadata.version,
    android: { ...config.android, versionCode: packageMetadata.androidVersionCode },
    plugins: [
      // Android mods execute in reverse registration order: run this after Expo's splash mod.
      './plugins/withAndroidStartupTheme.cjs',
      ...(config.plugins ?? []).map((entry) => {
        if (!Array.isArray(entry) || entry[0] !== 'expo-splash-screen') return entry;
        return [entry[0], { ...entry[1], android: {
          ...entry[1]?.android, ...startup, resizeMode: 'contain',
          dark: { backgroundColor: startup.backgroundColor, image: startup.image },
        } }];
      }),
      './plugins/withAndroidBuildSize.cjs',
    ],
  };
  if (!test) return versioned;
  return {
    ...versioned,
    name: 'AI健康·原生隔离测试',
    android: {
      ...versioned.android,
      package: 'com.aihealth.mvp.nativeconfigtest',
      allowBackup: false,
      permissions: [],
      blockedPermissions: [...new Set([...(config.android?.blockedPermissions ?? []),
        'android.permission.INTERNET', 'android.permission.CAMERA', 'android.permission.RECORD_AUDIO',
        'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO', 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        'android.permission.ACCESS_MEDIA_LOCATION',
        'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.VIBRATE'])],
    },
  };
};
