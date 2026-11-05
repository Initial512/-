import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const startup = require('../assets/brand/startup.json');
const app = require('../app.json').expo;
const configure = require('../app.config.cjs');
const { PNG } = require('pngjs');
const { applyStartupTheme } = require('../plugins/withAndroidStartupTheme.cjs');

test('Android startup uses the exact original icon background and existing transparent artwork', () => {
  const background = PNG.sync.read(readFileSync('assets/brand/background.png'));
  const icon = PNG.sync.read(readFileSync('assets/brand/icon.png'));
  const foreground = PNG.sync.read(readFileSync(startup.image));
  assert.equal(startup.backgroundColor, '#FEF7EE');
  for (let i = 0; i < background.data.length; i += 4) {
    assert.deepEqual([...background.data.subarray(i, i + 4)], [254, 247, 238, 255]);
  }
  assert.deepEqual([...icon.data.subarray(0, 4)], [254, 247, 238, 255]);
  assert.equal(foreground.width, 1024);
  assert.equal(foreground.height, 1024);
  assert.equal(foreground.data[3], 0);
  assert.ok(foreground.data.some((value: number, index: number) => index % 4 === 3 && value === 255));
});

test('resolved Android day/night splash matches startup while iOS and launcher icons stay unchanged', () => {
  const config = configure({ config: structuredClone(app) });
  const original = app.plugins.find((entry: unknown[]) => entry[0] === 'expo-splash-screen')[1];
  const splash = config.plugins.find((entry: unknown[]) => entry[0] === 'expo-splash-screen')[1];
  assert.equal(splash.backgroundColor, original.backgroundColor);
  assert.equal(splash.image, original.image);
  assert.equal(splash.android.backgroundColor, startup.backgroundColor);
  assert.equal(splash.android.dark.backgroundColor, startup.backgroundColor);
  assert.equal(splash.android.image, startup.image);
  assert.equal(splash.android.dark.image, startup.image);
  assert.equal(splash.android.imageWidth, startup.imageWidth);
  assert.equal(splash.android.resizeMode, 'contain');
  assert.deepEqual(config.android.adaptiveIcon, app.android.adaptiveIcon);
  assert.equal(config.icon, app.icon);
  assert.equal(config.plugins[0], './plugins/withAndroidStartupTheme.cjs');
});

test('build-size plugin disables GIF everywhere and limits only preview APKs to arm64-v8a', () => {
  const { applyBuildSize } = require('../plugins/withAndroidBuildSize.cjs');
  const base = () => [{ type: 'property', key: 'reactNativeArchitectures', value: 'armeabi-v7a,arm64-v8a,x86,x86_64' }, { type: 'property', key: 'expo.gif.enabled', value: 'true' }];
  const value = (props: { key: string; value: string }[], key: string) => props.find(p => p.key === key)?.value;
  const preview = applyBuildSize(base(), { preview: true });
  assert.equal(value(preview, 'reactNativeArchitectures'), 'arm64-v8a');
  assert.equal(value(preview, 'expo.gif.enabled'), 'false');
  const dev = applyBuildSize(base(), { preview: false });
  assert.equal(value(dev, 'reactNativeArchitectures'), 'armeabi-v7a,arm64-v8a,x86,x86_64');
  assert.equal(value(dev, 'expo.gif.enabled'), 'false');
});

test('real Expo splash mod chain preserves the final launch theme overrides', async () => {
  const { withPlugins } = require('expo/config-plugins');
  const resolved = configure({ config: structuredClone(app) });
  const plugins = resolved.plugins.filter((entry: string | unknown[]) =>
    entry === './plugins/withAndroidStartupTheme.cjs' || (Array.isArray(entry) && entry[0] === 'expo-splash-screen'));
  const config = withPlugins({ name: app.name, slug: app.slug, _internal: { projectRoot: process.cwd() } }, plugins);
  const result = await config.mods.android.styles({ ...config,
    modResults: { resources: { style: [{ $: { name: 'AppTheme' }, item: [] }] } },
    modRequest: { platform: 'android', modName: 'styles', projectRoot: process.cwd(), introspect: true },
  });
  const launch = result.modResults.resources.style.find((style: { $: { name: string } }) => style.$.name === 'Theme.App.SplashScreen');
  const values = Object.fromEntries(launch.item.map((item: { $: { name: string }; _: string }) => [item.$.name, item._]));
  assert.equal(values.windowSplashScreenBackground, '@color/splashscreen_background');
  assert.equal(values['android:windowBackground'], startup.backgroundColor);
  assert.equal(values['android:windowLightStatusBar'], 'true');
  assert.equal(values.windowSplashScreenIconBackgroundColor, '@android:color/transparent');
});

test('generated launch theme uses cream, dark system icons and transparent icon backing without changing app bars', () => {
  const xml = { resources: { style: [
    { $: { name: 'AppTheme' }, item: [{ $: { name: 'android:statusBarColor' }, _: '@android:color/transparent' }] },
    { $: { name: 'Theme.App.SplashScreen' }, item: [{ $: { name: 'postSplashScreenTheme' }, _: '@style/AppTheme' }] },
  ] } };
  const result = applyStartupTheme(xml);
  const once = structuredClone(result);
  assert.deepEqual(applyStartupTheme(result), once);
  const values = (index: number) => Object.fromEntries(result.resources.style[index].item.map((item: { $: { name: string }; _: string }) => [item.$.name, item._]));
  assert.equal(values(0)['android:windowBackground'], startup.backgroundColor);
  assert.equal(values(0)['android:statusBarColor'], '@android:color/transparent');
  assert.equal(values(1)['android:windowLightStatusBar'], 'true');
  assert.equal(values(1)['android:windowLightNavigationBar'], 'true');
  assert.equal(values(1)['android:statusBarColor'], startup.backgroundColor);
  assert.equal(values(1).windowSplashScreenIconBackgroundColor, '@android:color/transparent');
  assert.equal(values(1).postSplashScreenTheme, '@style/AppTheme');
});
