import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
// Resolve through the real consumer so the test also checks override installation.
const jestRequire = createRequire(require.resolve('jest-config'));
const merge = jestRequire('deepmerge');

for (const [name, target] of [
  ['null-prototype target', Object.create(null)],
  ['nested null placeholder', { session: null }],
  ['own dangerous target key', JSON.parse('{"__proto__":{"injected":true}}')],
] as const) {
  test(`deepmerge blocks prototype poisoning for ${name}`, () => {
    const source = name === 'nested null placeholder'
      ? JSON.parse('{"session":{"__proto__":{"injected":true}}}')
      : JSON.parse('{"__proto__":{"injected":true}}');
    const result = merge(target, source);
    const value = name === 'nested null placeholder' ? result.session : result;
    assert.equal(Object.getPrototypeOf(value), Object.prototype);
    assert.equal(value.injected, undefined);
    assert.equal(Object.hasOwn(value, '__proto__'), false);
    assert.equal(({} as Record<string, unknown>).injected, undefined);
  });
}

test('deepmerge retains nested merges, cloning, arrays, symbols, special values and Jest merge options', () => {
  const symbol = Symbol('config');
  const date = new Date('2026-01-01');
  const source = { nested: { enabled: true }, list: [2], date, pattern: /test/i, [symbol]: 42 };
  const result = merge.all([{ nested: { name: 'config' }, list: [1] }, source]);
  assert.deepEqual(result.nested, { name: 'config', enabled: true });
  assert.notEqual(result.nested, source.nested);
  assert.deepEqual(result.list, [1, 2]);
  assert.equal(result[symbol], 42);
  assert.equal(result.date, date);
  assert.equal(result.pattern, source.pattern);
  assert.deepEqual(merge({ list: [1] }, { list: [2] }, { arrayMerge: (_target: unknown[], value: unknown[]) => value }), { list: [2] });
  assert.deepEqual(merge({ a: 1 }, { a: 2 }, { customMerge: () => (a: number, b: number) => a + b, isMergeableObject: () => true }), { a: 3 });
  assert.throws(() => merge.all({}), /array/);
});


test('installed Jest uses the local deepmerge security backport', () => {
  assert.equal(merge, require('deepmerge'));
});

test('deepmerge rejects dangerous keys before evaluating getters on either input', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const object = Object.defineProperty({}, key, { enumerable: true, get() { throw new Error('unsafe getter evaluated'); } });
    assert.deepEqual(merge(object, { safe: true }), { safe: true });
    assert.deepEqual(merge({ safe: true }, object), { safe: true });
  }
});

test('patched glob preserves tool file discovery and respects pre-cancelled scans', async () => {
  const { glob, globSync } = jestRequire('glob');
  const root = mkdtempSync(join(tmpdir(), 'health-dependency-glob-'));
  try {
    for (const file of ['src/main.ts', 'src/main.test.ts', 'src/nested/record.ts', '.hidden/secret.ts', 'node_modules/pkg/ignored.ts']) {
      const path = join(root, file); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, '');
    }
    const options = { cwd: root, nodir: true, ignore: ['node_modules/**', '**/*.test.ts'] };
    const expected = ['src/main.ts', 'src/nested/record.ts'];
    assert.deepEqual(globSync('**/*.ts', options).sort(), expected);
    assert.deepEqual((await glob('**/*.ts', options)).sort(), expected);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(glob('**/*.ts', { ...options, signal: controller.signal }), { name: 'AbortError' });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('patched minimatch preserves Expo fingerprint ignore patterns and optimizer results', () => {
  const fingerprintRequire = createRequire(require.resolve('@expo/fingerprint'));
  const { Minimatch, minimatch } = fingerprintRequire('minimatch');
  const pattern = new Minimatch('**/android/**', { dot: true, optimizationLevel: 2 });
  assert.equal(pattern.match('modules/photo-temp/android/build.gradle'), true);
  assert.equal(pattern.match('src/app/useAppBoot.ts'), false);
  assert.equal(minimatch('.expo/cache/config.json', '**/*.json', { dot: true }), true);
  assert.equal(minimatch('src/app/useAppBoot.ts', '**/*.{ts,tsx}', { optimizationLevel: 2 }), true);
  assert.equal(minimatch('src/app/useAppBoot.ts', '**/*.js', { optimizationLevel: 2 }), false);
});
