import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDeepSeekProductionGate, isAllowedDeepSeekApplicationId } from '../src/infrastructure/deepseek/productionTransportGate.ts';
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
    const expectedPlugins = structuredClone(config.plugins.filter((entry: unknown) => !Array.isArray(entry) || entry[0] !== 'expo-dev-client'));
    expectedPlugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen')[1].android = {
      backgroundColor: '#FEF7EE', image: './assets/brand/foreground.png', imageWidth: 240, resizeMode: 'contain',
      dark: { backgroundColor: '#FEF7EE', image: './assets/brand/foreground.png' },
    };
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

test('正式传输门控允许正式包与开发包，只拒绝其他身份', () => {
  assert.equal(isAllowedDeepSeekApplicationId('com.aihealth.mvp'), true);
  assert.equal(isAllowedDeepSeekApplicationId('com.aihealth.mvp.dev'), true);
  assert.equal(isAllowedDeepSeekApplicationId('com.aihealth.mvp.nativeconfigtest'), false);
  assert.equal(isAllowedDeepSeekApplicationId('com.aihealth.mvp.single'), false);
  assert.equal(isAllowedDeepSeekApplicationId(null), false);
});

test('F-08 single-request transport only accepts its native application ID', () => {
  execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {createDeepSeekProductionGate} from './src/infrastructure/deepseek/productionTransportGate.ts';
    const mock = async () => ({ status: 200, text: async () => 'fixture' });
    for (const id of ['com.aihealth.mvp', 'com.aihealth.mvp.dev', 'com.aihealth.mvp.nativeconfigtest', 'com.aihealth.mvp.single.other', null]) {
      assert.equal(createDeepSeekProductionGate(() => id).select(mock), null);
    }
    const selected = createDeepSeekProductionGate(() => 'com.aihealth.mvp.single').select(mock);
    assert.equal(selected, mock);
    assert.equal(await (await selected()).text(), 'fixture');
  `], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, EXPO_PUBLIC_SINGLE_REQUEST_TEST: 'true' },
  });
});

test('F-08/F-13 Expo resolves isolated package and manifest metadata and rejects profile mismatches', async () => {
  const eas = require('../eas.json');
  const projectRoot = fileURLToPath(new URL('..', import.meta.url));
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: projectRoot, encoding: 'utf8' }).trim();
  const cli = require.resolve('expo/bin/cli');
  const readConfig = (profile: 'preview' | 'single-request' | 'hosted-internal') => JSON.parse(execFileSync(process.execPath,
    [cli, 'config', '--type', 'introspect', '--json'], {
      cwd: projectRoot, encoding: 'utf8',
      env: { ...process.env, ...eas.build[profile].env, EAS_BUILD_PROFILE: profile, EAS_BUILD: '1',
        EAS_BUILD_PLATFORM: 'android', EAS_BUILD_GIT_COMMIT_HASH: sha, EXPO_OFFLINE: '1', EXPO_NO_DOTENV: '1' },
    }));
  const preview = readConfig('preview');
  const single = readConfig('single-request');
  const hosted = readConfig('hosted-internal');
  assert.equal(isEasBuild({ EAS_BUILD: '1' }), true, 'EAS Local Build uses EAS_BUILD=1');
  assert.equal(isEasBuild({ EAS_BUILD: 'true' }), true, 'EAS Cloud build uses EAS_BUILD=true');
  assert.equal(isEasBuild({ EAS_BUILD: undefined }), false);
  assert.equal(resolveBuildGitSha({ EAS_BUILD_GIT_COMMIT_HASH: sha }, projectRoot), sha);
  assert.throws(() => resolveBuildGitSha({}, projectRoot), /full EAS Git commit SHA/);
  assert.throws(() => resolveBuildGitSha({ EAS_BUILD_GIT_COMMIT_HASH: 'bad-sha' }, projectRoot), /full EAS Git commit SHA/);
  assert.throws(() => resolveBuildGitSha({ EAS_BUILD_GIT_COMMIT_HASH: 'ab'.repeat(20) }, projectRoot), /does not match current Git HEAD/);
  assert.equal(preview.android.package, 'com.aihealth.mvp');
  assert.equal(single.android.package, 'com.aihealth.mvp.single');
  assert.equal(single.android.allowBackup, false);
  assert.equal(hosted.android.package, preview.android.package);
  assert.equal(hosted.updates.enabled, false);
  const { verifyApkMetadata } = require('../scripts/verify-android-apk.cjs');
  const { XML } = require('expo/config-plugins');
  for (const [profile, config] of [['preview', preview], ['single-request', single], ['hosted-internal', hosted]]) {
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
  assert.throws(() => readAndroidBuildProfile({ ...eas.build['single-request'].env, EAS_BUILD_PROFILE: 'preview' }), /Preview/);
  assert.throws(() => readAndroidBuildProfile({ ...eas.build.preview.env, EAS_BUILD_PROFILE: 'single-request' }), /match its EAS build profile/);
  assert.throws(() => readAndroidBuildProfile({ ...eas.build['single-request'].env, EXPO_PUBLIC_SINGLE_REQUEST_TEST: 'false' }), /build flag/);
  const hostedEnv = eas.build['hosted-internal'].env;
  assert.throws(() => readAndroidBuildProfile({ ...hostedEnv, EXPO_PUBLIC_ACCOUNT_API_URL: 'http://localhost' }), /HTTPS/);
  assert.throws(() => readAndroidBuildProfile({ ...hostedEnv, EXPO_PUBLIC_ACCOUNT_DEV: 'true' }), /development features off/);
  const profiles = ['development', 'preview', 'single-request', 'native-test', 'hosted-internal'];
  for (const profile of profiles) {
    for (const variant of profiles) {
      const env = { ...eas.build[profile].env, EAS_BUILD: '1', EAS_BUILD_PROFILE: profile, APP_VARIANT: variant };
      if (profile === variant) assert.equal(readAndroidBuildProfile(env).profile, profile);
      else assert.throws(() => readAndroidBuildProfile(env), /Preview cannot|must match/);
    }
    assert.throws(() => readAndroidBuildProfile({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: profile }), /matching APP_VARIANT/);
  }
});

test('Fast Refresh 后新门控在首次选择时惰性读取原生 applicationId', () => {
  const fixture = async () => ({ status: 200, text: async () => '{"fixture":true}' });
  for (const [id, allowed] of [
    ['com.aihealth.mvp', true], ['com.aihealth.mvp.dev', true],
    ['com.aihealth.mvp.nativeconfigtest', false], ['com.unknown.app', false], [null, false],
  ] as const) {
    let reads = 0;
    const freshModule = createDeepSeekProductionGate(() => { reads += 1; return id; });
    assert.equal(freshModule.select(fixture), allowed ? fixture : null);
    assert.equal(reads, 1);
  }
  const nativePreview = createDeepSeekProductionGate(() => 'com.aihealth.mvp');
  nativePreview.initialize('com.aihealth.mvp.nativeconfigtest');
  assert.equal(nativePreview.select(fixture), null, '明确的隔离包身份不能被原生重读覆盖');
});

test('托管包沿用正式包名时仍禁止直接调用 DeepSeek', (context) => {
  const previous = process.env.EXPO_PUBLIC_HOSTED_INTERNAL;
  context.after(() => {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_HOSTED_INTERNAL;
    else process.env.EXPO_PUBLIC_HOSTED_INTERNAL = previous;
  });
  process.env.EXPO_PUBLIC_HOSTED_INTERNAL = 'true';
  const gate = createDeepSeekProductionGate(() => 'com.aihealth.mvp');
  assert.equal(gate.select(async () => { throw new Error('direct request'); }), null);
});

test('隔离包请求出口：有效 Key、注入 fetch、缺少环境变量均不能访问真实网络', () => {
  const output = execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {initializeDeepSeekTransport,mockRequestCount} from './src/infrastructure/deepseek/transportGate.ts';
    import {callDeepSeekChat} from './src/infrastructure/deepseek/client.ts';
    delete process.env.APP_VARIANT; delete process.env.EXPO_PUBLIC_NATIVE_TEST;
    let calls=0; globalThis.fetch=async()=>{calls++; throw Error('forbidden');};
    initializeDeepSeekTransport('com.aihealth.mvp.nativeconfigtest');
    for(let i=0;i<2;i++) {
      const r=await callDeepSeekChat({apiKey:'valid-looking-synthetic-credential',body:{},fetchImpl:globalThis.fetch});
      assert.equal(r.ok,true); assert.equal(r.model,'native-test-mock');
    }
    assert.equal(calls,0); assert.equal(mockRequestCount(),2); console.log('PASS real-fetch=0 mock=2');
  `], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.match(output, /PASS real-fetch=0 mock=2/);
});

test('原生身份未知时拒绝请求，不通过缺失环境变量恢复真实 fetch', () => {
  const output = execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {initializeDeepSeekTransport} from './src/infrastructure/deepseek/transportGate.ts';
    import {callDeepSeekChat} from './src/infrastructure/deepseek/client.ts';
    initializeDeepSeekTransport(null); let count=0;
    const r=await callDeepSeekChat({apiKey:'synthetic',body:{},fetchImpl:async()=>{count++;throw Error('forbidden');}});
    assert.equal(r.ok,false);assert.equal(count,0);console.log('PASS');
  `], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.match(output,/PASS/);
  assert.match(readFileSync(new URL('../src/infrastructure/deepseek/client.ts', import.meta.url),'utf8'), /selectDeepSeekTransport/);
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
