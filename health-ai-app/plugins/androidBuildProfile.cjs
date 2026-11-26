const SINGLE_REQUEST_APPLICATION_ID = 'com.aihealth.mvp.single';
const GATEWAY_TEST_APPLICATION_ID = 'com.aihealth.mvp.gatewaytest';
const RELEASE_APPLICATION_ID = 'com.aihealth.mvp';
const BUILD_METADATA_PREFIX = 'com.aihealth.build.';
const BUILD_GIT_SHA_PATTERN = /^[0-9a-f]{40}$/u;
const { existsSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { execFileSync } = require('node:child_process');

function hasGitMetadata(projectRoot) {
  let directory = resolve(projectRoot);
  for (;;) {
    if (existsSync(join(directory, '.git'))) return true;
    const parent = dirname(directory);
    if (parent === directory) return false;
    directory = parent;
  }
}

// EAS Cloud currently exposes "true" while EAS Local Build 27.x exposes "1".
function isEasBuild(env) {
  return env.EAS_BUILD === 'true' || env.EAS_BUILD === '1';
}

function resolveBuildGitSha(env, projectRoot) {
  const buildSha = env.EAS_BUILD_GIT_COMMIT_HASH;
  if (!BUILD_GIT_SHA_PATTERN.test(buildSha ?? '')) {
    throw new Error('Android build metadata requires a full EAS Git commit SHA');
  }

  // EAS resolves this value from the source checkout before copying the project
  // into its temporary build directory. Compare it with HEAD whenever the
  // config is evaluated in that checkout; the isolated build copy may not have .git.
  if (hasGitMetadata(projectRoot)) {
    const currentHead = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (currentHead !== buildSha) {
      throw new Error('EAS_BUILD_GIT_COMMIT_HASH does not match current Git HEAD');
    }
  }
  return buildSha;
}

function readAndroidBuildProfile(env) {
  const profile = env.EAS_BUILD_PROFILE;
  const variant = env.APP_VARIANT;
  const easBuild = isEasBuild(env);
  const singleRequest = variant === 'single-request';
  const enabled = env.EXPO_PUBLIC_SINGLE_REQUEST_TEST === 'true';
  const variants = ['development', 'preview', 'single-request', 'native-test', 'gateway-test', 'hosted-internal'];
  const gatewayTest = variant === 'gateway-test';
  const hostedInternal = variant === 'hosted-internal';
  if (variant && !variants.includes(variant)) throw new Error('Unknown APP_VARIANT');
  if (profile && variant && profile !== variant) {
    if (profile === 'preview') throw new Error('Preview cannot use an isolated APP_VARIANT');
    throw new Error('APP_VARIANT must match its EAS build profile');
  }
  if (easBuild && variants.includes(profile) && profile !== variant) {
    throw new Error('EAS build requires the matching APP_VARIANT');
  }
  if (singleRequest !== enabled || (profile && (profile === 'single-request') !== singleRequest)
    || (singleRequest && (env.EXPO_PUBLIC_INTERNAL_BUILD === 'true' || env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE === 'true'))
    || (easBuild && singleRequest && profile !== 'single-request')) {
    throw new Error('Single-request requires its matching EAS profile, variant and build flag');
  }
  if (gatewayTest !== (env.EXPO_PUBLIC_GATEWAY_TEST === 'true')
    || (profile && (profile === 'gateway-test') !== gatewayTest)) {
    throw new Error('Gateway test requires its matching EAS profile, variant and build flag');
  }
  if (hostedInternal !== (env.EXPO_PUBLIC_HOSTED_INTERNAL === 'true')
    || (profile && (profile === 'hosted-internal') !== hostedInternal)
    || (hostedInternal && [env.EXPO_PUBLIC_INTERNAL_BUILD, env.EXPO_PUBLIC_ACCOUNT_DEV,
      env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE].includes('true'))) {
    throw new Error('Hosted internal requires its matching profile and build flag, with development features off');
  }
  if (['preview', 'gateway-test', 'native-test'].includes(profile || variant)
      && [env.EXPO_PUBLIC_INTERNAL_BUILD, env.EXPO_PUBLIC_ACCOUNT_DEV, env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE].includes('true')) {
    throw new Error('This profile requires development features off');
  }
  const managedGateway = gatewayTest || hostedInternal;
  if (managedGateway) {
    const origin = URL.canParse(env.EXPO_PUBLIC_ACCOUNT_API_URL ?? '')
      ? new URL(env.EXPO_PUBLIC_ACCOUNT_API_URL) : null;
    if (!origin || origin.protocol !== 'https:' || origin.username || origin.password
      || origin.pathname !== '/' || origin.search || origin.hash) {
      throw new Error('Managed gateway requires an HTTPS account API origin');
    }
  }
  return { profile, singleRequest, gatewayTest, hostedInternal, managedGateway, nativeTest: profile === 'native-test' || variant === 'native-test' };
}

module.exports = {
  SINGLE_REQUEST_APPLICATION_ID,
  GATEWAY_TEST_APPLICATION_ID,
  RELEASE_APPLICATION_ID,
  BUILD_METADATA_PREFIX,
  isEasBuild,
  resolveBuildGitSha,
  readAndroidBuildProfile,
};
