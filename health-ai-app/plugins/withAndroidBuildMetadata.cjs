const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');
const { BUILD_METADATA_PREFIX } = require('./androidBuildProfile.cjs');

module.exports = (config, { profile, gitSha, singleRequest }) => {
  if (!profile || !/^[0-9a-f]{40}$/u.test(gitSha ?? '')) {
    throw new Error('Android build metadata requires an EAS profile and a full Git commit SHA');
  }
  return withAndroidManifest(config, mod => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    for (const [key, value] of Object.entries({ profile, gitSha, singleRequest: String(singleRequest) })) {
      AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, BUILD_METADATA_PREFIX + key, value);
    }
    return mod;
  });
};
