import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isPhotoTempPrototypeEnabled } from '../src/features/photoTemp/photoTempGate.ts';

const require = createRequire(import.meta.url);

type Previous = { flag: string | undefined; profile: string | undefined; internal: string | undefined };

function withEnv<T>(flag: string | undefined, profile: string | undefined, run: () => T): T {
  const previous: Previous = {
    flag: process.env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE,
    profile: process.env.EAS_BUILD_PROFILE,
    internal: process.env.EXPO_PUBLIC_INTERNAL_BUILD,
  };
  const setOrDelete = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  };
  try {
    setOrDelete('EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE', flag);
    setOrDelete('EAS_BUILD_PROFILE', profile);
    return run();
  } finally {
    setOrDelete('EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE', previous.flag);
    setOrDelete('EAS_BUILD_PROFILE', previous.profile);
    setOrDelete('EXPO_PUBLIC_INTERNAL_BUILD', previous.internal);
  }
}

function resolvePrototype(flag: string | undefined, profile: string | undefined) {
  return withEnv(flag, profile, () => {
    const file = require.resolve('../metro.config.js');
    delete require.cache[file];
    const config = require('../metro.config.js');
    const context = { resolveRequest: (_: unknown, name: string) => ({ type: 'normal' as const, name }) };
    return config.resolver.resolveRequest(
      context,
      './src/features/photoTemp/PhotoTempPrototypeScreen.tsx',
      'android'
    );
  });
}

test('原型页：未显式开启时替换为空桩，真实页面不进入生产 Bundle', () => {
  for (const flag of [undefined, 'false', 'TRUE', '1', ' true']) {
    const resolved = resolvePrototype(flag, undefined);
    assert.match(resolved.filePath, /photoTempDisabled\.tsx$/, `flag=${String(flag)} 必须使用空桩`);
  }
});

test('原型页：preview 与 native-test 对开发开关失败关闭', () => {
  for (const profile of ['preview', 'native-test']) {
    assert.throws(() => resolvePrototype('true', profile), /development features off/);
    assert.match(resolvePrototype('false', profile).filePath, /photoTempDisabled\.tsx$/);
  }
});

test('原型页：开发 profile + 显式 true 才保留真实现，且不影响原有隔离规则', () => {
  withEnv('true', 'development', () => {
    const file = require.resolve('../metro.config.js');
    delete require.cache[file];
    const config = require('../metro.config.js');
    const context = { resolveRequest: (_: unknown, name: string) => ({ type: 'normal' as const, name }) };
    assert.equal(config.resolver.resolveRequest(context, './src/features/photoTemp/PhotoTempPrototypeScreen.tsx', 'android').type, 'normal');
    assert.match(config.resolver.resolveRequest(context, './src/features/nativeTest/NativeTestScreen.tsx', 'android').filePath, /nativeTestDisabled\.tsx$/);
    assert.match(config.resolver.resolveRequest(context, './src/features/internal/InternalDiagnosticsScreen.tsx', 'android').filePath, /internalDisabled\.tsx$/);
  });
});

function withDev<T>(dev: boolean, run: () => T): T {
  const key = '__DEV__';
  const had = Object.prototype.hasOwnProperty.call(globalThis, key);
  const previous = (globalThis as Record<string, unknown>)[key];
  (globalThis as Record<string, unknown>)[key] = dev;
  try {
    return run();
  } finally {
    if (had) (globalThis as Record<string, unknown>)[key] = previous;
    else delete (globalThis as Record<string, unknown>)[key];
  }
}

test('原型开关函数：__DEV__ 为 false 时即使变量为 true 也禁用', () => {
  withEnv('true', undefined, () => {
    assert.equal(withDev(false, () => isPhotoTempPrototypeEnabled()), false);
    assert.equal(withDev(true, () => isPhotoTempPrototypeEnabled()), true);
  });
  withEnv(undefined, undefined, () => {
    assert.equal(withDev(true, () => isPhotoTempPrototypeEnabled()), false);
  });
});
