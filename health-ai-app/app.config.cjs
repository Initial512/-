if (process.env.EAS_BUILD_PROFILE === 'preview' && process.env.APP_VARIANT && process.env.APP_VARIANT !== 'preview') throw new Error('Preview cannot use an isolated APP_VARIANT');
module.exports = ({ config }) => {
  const test = process.env.EAS_BUILD_PROFILE === 'native-test' || process.env.APP_VARIANT === 'native-test';
  if (!test) return config;
  return {
    ...config,
    name: 'AI健康·原生隔离测试',
    android: {
      ...config.android,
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
