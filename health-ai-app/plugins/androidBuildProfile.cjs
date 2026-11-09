const SINGLE_REQUEST_APPLICATION_ID = 'com.aihealth.mvp.single';
const BUILD_METADATA_PREFIX = 'com.aihealth.build.';

function readAndroidBuildProfile(env) {
  const profile = env.EAS_BUILD_PROFILE;
  const variant = env.APP_VARIANT;
  const singleRequest = variant === 'single-request';
  const enabled = env.EXPO_PUBLIC_SINGLE_REQUEST_TEST === 'true';
  const variants = ['development', 'preview', 'single-request', 'native-test'];
  if (variant && !variants.includes(variant)) throw new Error('Unknown APP_VARIANT');
  if (profile && variant && profile !== variant) {
    if (profile === 'preview') throw new Error('Preview cannot use an isolated APP_VARIANT');
    throw new Error('APP_VARIANT must match its EAS build profile');
  }
  if (env.EAS_BUILD === 'true' && variants.includes(profile) && profile !== variant) {
    throw new Error('EAS build requires the matching APP_VARIANT');
  }
  if (singleRequest !== enabled || (profile && (profile === 'single-request') !== singleRequest)
    || (singleRequest && (env.EXPO_PUBLIC_INTERNAL_BUILD === 'true' || env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE === 'true'))
    || (env.EAS_BUILD === 'true' && singleRequest && profile !== 'single-request')) {
    throw new Error('Single-request requires its matching EAS profile, variant and build flag');
  }
  return { profile, singleRequest, nativeTest: profile === 'native-test' || variant === 'native-test' };
}

module.exports = { SINGLE_REQUEST_APPLICATION_ID, BUILD_METADATA_PREFIX, readAndroidBuildProfile };
