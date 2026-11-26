import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const cli = require.resolve('expo/bin/cli');
const eas = require('../eas.json');
const overlay = 'android.permission.SYSTEM_ALERT_WINDOW';
const normalPermissions = ['CAMERA', 'INTERNET', 'READ_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VISUAL_USER_SELECTED', 'VIBRATE'];

function resolveConfig(profile?: string) {
  const env = { ...process.env };
  for (const key of ['EAS_BUILD', 'EAS_BUILD_PLATFORM', 'EAS_BUILD_PROFILE', 'APP_VARIANT',
    'EXPO_PUBLIC_SINGLE_REQUEST_TEST', 'EXPO_PUBLIC_INTERNAL_BUILD', 'EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE']) delete env[key];
  Object.assign(env, { EXPO_OFFLINE: '1', EXPO_NO_DOTENV: '1', ...(profile ? {
    ...eas.build[profile].env, EAS_BUILD_PROFILE: profile,
  } : {}) });
  return JSON.parse(execFileSync(process.execPath, [cli, 'config', '--type', 'introspect', '--json'], {
    cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }));
}

test('B-05 production and isolated profiles emit an overlay removal marker; development preserves debugging permission', () => {
  const metadata = require('../package.json');
  const base = require('../app.json').expo;
  for (const profile of [undefined, 'preview', 'single-request', 'development', 'native-test']) {
    const config = resolveConfig(profile);
    assert.equal(config.version, metadata.version);
    assert.equal(config.android.versionCode, metadata.androidVersionCode);
    const permissions = config._internal.modResults.android.manifest.manifest['uses-permission'];
    const entries = permissions.filter((p: { $: Record<string, string> }) => p.$['android:name'] === overlay);
    assert.equal(entries.length, 1, `${profile}: single overlay declaration/marker`);
    const blocked = profile !== 'development';
    assert.equal(config.android.blockedPermissions.includes(overlay), blocked, `${profile}: overlay blocking policy`);
    assert.equal(entries[0].$['tools:node'], blocked ? 'remove' : undefined, `${profile}: actual Manifest Mod output`);
    for (const permission of base.android.blockedPermissions) {
      assert.ok(config.android.blockedPermissions.includes(permission), `${profile}: keep existing blocks`);
    }
    if (profile !== 'native-test') {
      assert.deepEqual([...config.android.permissions].sort(), normalPermissions.filter(name => name !== 'VIBRATE')
        .map(name => `android.permission.${name}`).sort(), `${profile}: retain existing plugin-resolved permissions only`);
      for (const name of normalPermissions) {
        assert.ok(permissions.some((p: { $: Record<string, string> }) =>
          p.$['android:name'] === `android.permission.${name}` && p.$['tools:node'] !== 'remove'), `${profile}: retain ${name}`);
      }
      const expectedBlocked = [...base.android.blockedPermissions, ...(blocked ? [overlay] : [])];
      assert.deepEqual(config.android.blockedPermissions, expectedBlocked, `${profile}: only block overlay additionally`);
    } else {
      assert.deepEqual(config.android.permissions, []);
      assert.ok(permissions.some((p: { $: Record<string, string> }) => p.$['android:name'] === 'android.permission.INTERNET' && p.$['tools:node'] === 'remove'));
    }
    assert.ok(config.plugins.some((p: unknown) => p === 'expo-secure-store'));
    assert.ok(config.plugins.some((p: unknown) => p === 'expo-sqlite'));
    assert.ok(config.plugins.some((p: unknown) => Array.isArray(p) && p[0] === 'expo-camera'));
    assert.equal(config.plugins.some((p: unknown) => Array.isArray(p) && p[0] === 'expo-dev-client'), profile === 'development');
  }
});
