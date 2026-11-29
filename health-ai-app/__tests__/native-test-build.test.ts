import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { isEasBuild, readAndroidBuildProfile, resolveBuildGitSha } = require('../plugins/androidBuildProfile.cjs');

test('native-test 配置真实独立包名且移除网络权限，preview 保留配置并移除悬浮窗权限', () => {
  const config = require('../app.json').expo;
  const packageMetadata = require('../package.json');
  const devClient = config.plugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-dev-client');
  assert.deepEqual(devClient, ['expo-dev-client', { launchMode: 'most-recent' }]);
  const configure = require('../app.config.cjs');
  const priorProfile = process.env.EAS_BUILD_PROFILE; const priorVariant = process.env.APP_VARIANT;
  try {
    delete process.env.APP_VARIANT; process.env.EAS_BUILD_PROFILE = 'native-test';
    const testConfig = configure({ config });
    assert.equal(testConfig.android.package, 'com.aihealth.mvp.nativeconfigtest');
    assert.equal(testConfig.version, packageMetadata.version);
    assert.equal(testConfig.android.versionCode, packageMetadata.androidVersionCode);
    assert.ok(testConfig.android.blockedPermissions.includes('android.permission.INTERNET'));
    process.env.EAS_BUILD_PROFILE = 'preview';
    const previewConfig = configure({ config });
    const expectedPlugins = config.plugins
      .filter((entry: unknown) => !Array.isArray(entry) || entry[0] !== 'expo-dev-client')
      .map((entry: unknown) => entry === 'expo-splash-screen' ? [entry, {
        backgroundColor: '#EAF3FF', image: './assets/brand/splash-icon.png', imageWidth: 144, resizeMode: 'contain',
        android: { dark: { backgroundColor: '#EAF3FF', image: './assets/brand/splash-icon.png' } },
      }] : entry);
    expectedPlugins.unshift('./plugins/withAndroidStartupTheme.cjs');
    expectedPlugins.push('./plugins/withAndroidBuildSize.cjs', './plugins/withAndroidDataExtractionRules.cjs', './plugins/withAndroidReleaseSecurity.cjs');
    assert.deepEqual(previewConfig, {
      ...config,
      version: packageMetadata.version,
      android: { ...config.android, versionCode: packageMetadata.androidVersionCode,
        blockedPermissions: [...config.android.blockedPermissions, 'android.permission.SYSTEM_ALERT_WINDOW'] },
      plugins: expectedPlugins,
    });
    const eas = require('../eas.json');
    assert.equal(eas.build['native-test'].android.buildType, 'apk');
    assert.equal(eas.build.preview.env.EXPO_PUBLIC_INTERNAL_BUILD, 'false');
  } finally {
    if (priorProfile === undefined) delete process.env.EAS_BUILD_PROFILE; else process.env.EAS_BUILD_PROFILE = priorProfile;
    if (priorVariant === undefined) delete process.env.APP_VARIANT; else process.env.APP_VARIANT = priorVariant;
  }
});



test('F-08/F-13 Expo resolves isolated package and manifest metadata and rejects profile mismatches', async () => {
  const eas = require('../eas.json');
  const projectRoot = fileURLToPath(new URL('..', import.meta.url));
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: projectRoot, encoding: 'utf8' }).trim();
  const cli = require.resolve('expo/bin/cli');
  const readConfig = (profile: 'preview' | 'hosted-internal') => JSON.parse(execFileSync(process.execPath,
    [cli, 'config', '--type', 'introspect', '--json'], {
      cwd: projectRoot, encoding: 'utf8',
      env: { ...process.env, ...eas.build[profile].env, EAS_BUILD_PROFILE: profile, EAS_BUILD: '1',
        EAS_BUILD_PLATFORM: 'android', EAS_BUILD_GIT_COMMIT_HASH: sha, EXPO_OFFLINE: '1', EXPO_NO_DOTENV: '1' },
    }));
  const preview = readConfig('preview');
  const hosted = readConfig('hosted-internal');
  assert.equal(isEasBuild({ EAS_BUILD: '1' }), true, 'EAS Local Build uses EAS_BUILD=1');
  assert.equal(isEasBuild({ EAS_BUILD: 'true' }), true, 'EAS Cloud build uses EAS_BUILD=true');
  assert.equal(isEasBuild({ EAS_BUILD: undefined }), false);
  assert.equal(resolveBuildGitSha({ EAS_BUILD_GIT_COMMIT_HASH: sha }, projectRoot), sha);
  assert.throws(() => resolveBuildGitSha({}, projectRoot), /full EAS Git commit SHA/);
  assert.throws(() => resolveBuildGitSha({ EAS_BUILD_GIT_COMMIT_HASH: 'bad-sha' }, projectRoot), /full EAS Git commit SHA/);
  assert.throws(() => resolveBuildGitSha({ EAS_BUILD_GIT_COMMIT_HASH: 'ab'.repeat(20) }, projectRoot), /does not match current Git HEAD/);
  assert.equal(preview.android.package, 'com.aihealth.mvp');
  assert.equal(hosted.android.package, preview.android.package);
  assert.equal(hosted.updates.enabled, false);
  const { verifyApkMetadata } = require('../scripts/verify-android-apk.cjs');
  const { XML } = require('expo/config-plugins');
  for (const [profile, config] of [['preview', preview], ['hosted-internal', hosted]]) {
    const android = config._internal.modResults.android;
    assert.equal(android.gradleProperties.find((item: { key: string }) => item.key === 'reactNativeArchitectures')?.value, 'arm64-v8a');
    const manifest = android.manifest.manifest;
    assert.equal(manifest.application[0].$['android:usesCleartextTraffic'], 'false');
    assert.ok(!JSON.stringify(manifest.application[0].activity).includes('android.intent.category.BROWSABLE'));
    const metadata = Object.fromEntries((manifest.application[0]['meta-data'] ?? [])
      .filter((item: { $: { 'android:name': string } }) => item.$['android:name'].startsWith('com.aihealth.build.'))
      .map((item: { $: { 'android:name': string; 'android:value': string } }) => [
        item.$['android:name'].slice('com.aihealth.build.'.length), item.$['android:value'],
      ]));
    assert.deepEqual(metadata, {
      profile,
      gitSha: sha,
      singleRequest: String(profile === 'single-request'),
    }, `${profile} Expo Manifest Mod output must contain all three build metadata fields`);
    // Package is assigned by Gradle when it assembles the final binary manifest.
    manifest.$.package = config.android.package;
    manifest.$['android:versionName'] = config.version;
    manifest.$['android:versionCode'] = String(config.android.versionCode);
    const xml = XML.format({ manifest });
    const arm64 = 'lib/arm64-v8a/libreactnative.so\n';
    assert.equal((await verifyApkMetadata(xml, arm64, profile, sha)).singleRequest, profile === 'single-request');
    for (const key of ['profile', 'gitSha', 'singleRequest']) {
      const fieldName = `com.aihealth.build.${key}`;
      const missing = structuredClone(manifest);
      missing.application[0]['meta-data'] = missing.application[0]['meta-data']
        .filter((item: { $: { 'android:name': string } }) => item.$['android:name'] !== fieldName);
      await assert.rejects(verifyApkMetadata(XML.format({ manifest: missing }), arm64, profile, sha),
        new RegExp(`metadata mismatch for ${key}`, 'u'));

      const inconsistent = structuredClone(manifest);
      const field = inconsistent.application[0]['meta-data']
        .find((item: { $: { 'android:name': string } }) => item.$['android:name'] === fieldName);
      field.$['android:value'] = key === 'singleRequest' ? String(profile !== 'single-request') : 'mismatch';
      await assert.rejects(verifyApkMetadata(XML.format({ manifest: inconsistent }), arm64, profile, sha),
        new RegExp(`metadata mismatch for ${key}`, 'u'));
    }
    for (const attribute of ['versionName', 'versionCode']) {
      const field = new RegExp(` android:${attribute}="[^"]+"`, 'u');
      for (const replacement of ['', ` android:${attribute}="999"`]) {
        await assert.rejects(verifyApkMetadata(xml.replace(field, replacement), arm64, profile, sha), /version mismatch/);
      }
    }
    await assert.rejects(verifyApkMetadata(xml, arm64, profile, 'cd'.repeat(20)), /gitSha/);
    await assert.rejects(verifyApkMetadata(xml, arm64 + 'lib/x86_64/libreactnative.so', profile, sha), /ABI mismatch/);
    await assert.rejects(verifyApkMetadata(xml.replace(`android:value="${profile}"`, 'android:value="development"'),
      arm64, profile, sha), /metadata mismatch for profile/);
  }
  assert.throws(() => readAndroidBuildProfile({ ...eas.build.preview.env, EAS_BUILD_PROFILE: 'single-request' }), /Unknown EAS build profile/);
  const hostedEnv = eas.build['hosted-internal'].env;
  assert.throws(() => readAndroidBuildProfile({ ...hostedEnv, EXPO_PUBLIC_ACCOUNT_API_URL: 'http://localhost' }), /HTTPS/);
  assert.throws(() => readAndroidBuildProfile({ ...hostedEnv, EXPO_PUBLIC_ACCOUNT_DEV: 'true' }), /development features off/);
  const profiles = ['development', 'preview', 'native-test', 'hosted-internal'];
  for (const profile of profiles) {
    for (const variant of profiles) {
      const env = { ...eas.build[profile].env, EAS_BUILD: '1', EAS_BUILD_PROFILE: profile, APP_VARIANT: variant };
      if (profile === variant) assert.equal(readAndroidBuildProfile(env).profile, profile);
      else assert.throws(() => readAndroidBuildProfile(env), /Preview cannot|must match/);
    }
    assert.throws(() => readAndroidBuildProfile({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: profile }), /matching APP_VARIANT/);
  }
});







test('Web account preview disables the hosted endpoint only in Web development', () => {
  const hosted = require('../eas.json').build['hosted-internal'].env;
  const flags = new URL('../src/config/accountFlags.ts', import.meta.url).href;
  for (const [platform, dev, expectedPreview] of [
    ['web', true, true],
    ['web', false, false],
    ['android', true, false],
    ['android', false, false],
  ] as const) {
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { accountApiUrl, isManagedGatewayBuild, isWebAccountPreview } from ${JSON.stringify(flags)};
      globalThis.__DEV__ = ${dev};
      console.log(JSON.stringify([isWebAccountPreview(), accountApiUrl(),
        isManagedGatewayBuild('com.aihealth.mvp'), isManagedGatewayBuild(null)]));
    `], { env: { ...process.env, ...hosted, EXPO_OS: platform }, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(output), [expectedPreview, expectedPreview ? '' : hosted.EXPO_PUBLIC_ACCOUNT_API_URL, true, false]);
  }
});
