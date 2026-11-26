const {
  SINGLE_REQUEST_APPLICATION_ID,
  GATEWAY_TEST_APPLICATION_ID,
  RELEASE_APPLICATION_ID,
  isEasBuild,
  readAndroidBuildProfile,
  resolveBuildGitSha,
} = require('./plugins/androidBuildProfile.cjs');
const packageMetadata = require('./package.json');
const appRoot = require('node:path').dirname(require.resolve('./package.json'));
const startup = require('./assets/brand/startup.json');
if (!Number.isSafeInteger(packageMetadata.androidVersionCode) || packageMetadata.androidVersionCode < 1) throw new Error('package.json must define a positive androidVersionCode');
module.exports = ({ config }) => {
  const { profile, singleRequest, nativeTest, gatewayTest, hostedInternal } = readAndroidBuildProfile(process.env);
  const development = profile === 'development' || process.env.APP_VARIANT === 'development';
  const versioned = {
    ...config,
    version: packageMetadata.version,
    android: {
      ...config.android,
      versionCode: packageMetadata.androidVersionCode,
      // Keep development overlays; release-like profiles remove the template/library permission.
      blockedPermissions: [...new Set([...(config.android?.blockedPermissions ?? []),
        ...(development ? [] : ['android.permission.SYSTEM_ALERT_WINDOW'])])],
    },
    plugins: [
      // Android mods execute in reverse registration order: run this after Expo's splash mod.
      './plugins/withAndroidStartupTheme.cjs',
      ...(config.plugins ?? []).filter(entry => development || (Array.isArray(entry) ? entry[0] : entry) !== 'expo-dev-client').map((entry) => {
        if (!Array.isArray(entry) || entry[0] !== 'expo-splash-screen') return entry;
        return [entry[0], { ...entry[1], android: {
          ...entry[1]?.android, ...startup, resizeMode: 'contain',
          dark: { backgroundColor: startup.backgroundColor, image: startup.image },
        } }];
      }),
      './plugins/withAndroidBuildSize.cjs',
      './plugins/withAndroidDataExtractionRules.cjs',
      ...(development ? [] : ['./plugins/withAndroidReleaseSecurity.cjs']),
    ],
  };
  if (isEasBuild(process.env) && process.env.EAS_BUILD_PLATFORM === 'android') {
    versioned.plugins.push(['./plugins/withAndroidBuildMetadata.cjs', {
      profile,
      gitSha: resolveBuildGitSha(process.env, appRoot),
      singleRequest,
    }]);
  }
  if (singleRequest) return {
    ...versioned,
    name: '轻食记·单次请求内测',
    android: { ...versioned.android, package: SINGLE_REQUEST_APPLICATION_ID, allowBackup: false },
  };
  if (gatewayTest) return {
    ...versioned,
    name: '轻食记·网关联调',
    updates: { ...versioned.updates, enabled: false },
    android: { ...versioned.android, package: GATEWAY_TEST_APPLICATION_ID, allowBackup: false },
  };
  if (hostedInternal) return {
    ...versioned,
    updates: { ...versioned.updates, enabled: false },
    android: { ...versioned.android, package: RELEASE_APPLICATION_ID, allowBackup: false },
  };
  if (!nativeTest) return versioned;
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
