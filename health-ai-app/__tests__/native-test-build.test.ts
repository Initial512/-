import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createDeepSeekProductionGate, isAllowedDeepSeekApplicationId } from '../src/infrastructure/deepseek/productionTransportGate.ts';
const require = createRequire(import.meta.url);

test('native-test 配置真实独立包名且移除网络权限，preview 仅增加明确的 Android 启动主题', () => {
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
    const expectedPlugins = structuredClone(config.plugins);
    expectedPlugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen')[1].android = {
      backgroundColor: '#FEF7EE', image: './assets/brand/foreground.png', imageWidth: 240, resizeMode: 'contain',
      dark: { backgroundColor: '#FEF7EE', image: './assets/brand/foreground.png' },
    };
    expectedPlugins.unshift('./plugins/withAndroidStartupTheme.cjs');
    expectedPlugins.push('./plugins/withAndroidBuildSize.cjs');
    assert.deepEqual(previewConfig, {
      ...config,
      version: packageMetadata.version,
      android: { ...config.android, versionCode: packageMetadata.androidVersionCode },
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
  assert.equal(isAllowedDeepSeekApplicationId(null), false);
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
