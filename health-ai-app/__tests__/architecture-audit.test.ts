import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditArchitecture, auditProductionReplacements, productionReplacements } from '../scripts/architecture-audit.ts';
import { makeTempDir } from './helpers/nodeAdapters.ts';

function fixture(t: TestContext) {
  const { dir, cleanup } = makeTempDir('architecture-audit-');
  t.after(cleanup);
  const put = (file: string, contents: string) => {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  };
  put('tsconfig.json', JSON.stringify({ compilerOptions: {
    module: 'preserve', moduleResolution: 'bundler', paths: { '@/*': ['./src/*'] },
  } }));
  for (const file of ['src/app/entry.ts', 'src/infrastructure/photos/index.ts', 'src/domain/meal.ts']) {
    put(file, 'export const value = 1;');
  }
  return { put, audit: () => auditArchitecture(dir) };
}

test('architecture audit resolves forbidden relative and alias edges across all dependency forms', t => {
  const { put, audit } = fixture(t);
  put('src/features/meals/screen.ts', [
    "import '../../infrastructure/photos';",
    "import '@/app/entry.ts';",
    "import type { Value } from '@/infrastructure/photos/index';",
    "export { value } from '@/infrastructure/photos';",
    "export * from '../../app/entry';",
    "const load = () => import('@/infrastructure/photos');",
    "const entry = require('../../app/entry.ts');",
    "type TypeQuery = typeof import('@/app/entry');",
    "import Legacy = require('../../app/entry');",
    "const unsafe = (path: string) => import(path);",
  ].join('\n'));
  put('src/infrastructure/persistence/db.ts', "import '@/app/entry';");
  const violations = audit();
  assert.equal(violations.length, 11);
  for (let line = 1; line <= 10; line++) assert.ok(violations.some(text => text.startsWith(`src/features/meals/screen.ts:${line} `)));
  assert.match(violations.join('\n'), /src\/infrastructure\/persistence\/db.ts:1 src\/infrastructure\/persistence\/ → src\/app\//);
  assert.match(violations.join('\n'), /resolves to src\/infrastructure\/photos\/index.ts/);
});

test('architecture audit allows explicit diagnostics and normal edges, but checks neighbors', t => {
  const { put, audit } = fixture(t);
  for (const file of ['internal/InternalDiagnosticsScreen.tsx', 'nativeTest/NativeTestScreen.tsx', 'photoTemp/PhotoTempPrototypeScreen.tsx']) {
    put(`src/features/${file}`, "import '@/infrastructure/photos';");
  }
  put('src/features/meals/screen.ts', "import '@/domain/meal';\nimport 'react-native';");
  put('src/infrastructure/persistence/db.ts', "import '../photos';");
  put('__tests__/feature.test.ts', "import '@/app/entry';");
  assert.deepEqual(audit(), []);
  put('src/features/internal/neighbor.ts', "import '@/infrastructure/photos';");
  assert.equal(audit().length, 1);
});

test('architecture audit rejects restoring the old MealCameraScreen import', t => {
  const { put, audit } = fixture(t);
  const file = 'src/features/meals/MealCameraScreen.tsx';
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  put('src/infrastructure/photos/androidPhotoTemp.ts', 'export const getAndroidPhotoTemp = () => {};');
  for (const match of source.matchAll(/from ['"](\.[^'"]+)['"]/g)) {
    put(join(dirname(file), match[1]!), 'export {};');
  }
  put(file, source);
  assert.deepEqual(audit(), []);
  put(file, "import { getAndroidPhotoTemp } from '../../infrastructure/photos/androidPhotoTemp.ts';\n" + source);
  assert.deepEqual(audit(), [
    `${file}:1 src/features/ → src/infrastructure/: forbidden dependency "../../infrastructure/photos/androidPhotoTemp.ts" resolves to src/infrastructure/photos/androidPhotoTemp.ts`,
  ]);
});

test('architecture audit reports the full D-Final conditional auditBridge chain', t => {
  const { put, audit } = fixture(t);
  put('src/features/meals/MealCameraScreen.tsx', 'if (__DEV__) void import("../../ui/auditBridge.ts");');
  put('src/ui/auditBridge.ts', 'export * from "../infrastructure/photos";');
  assert.deepEqual(audit(), [
    'src/ui/auditBridge.ts:1 src/features/ → src/infrastructure/: forbidden dependency "../infrastructure/photos" resolves to src/infrastructure/photos/index.ts; chain: src/features/meals/MealCameraScreen.tsx:1 → src/ui/auditBridge.ts:1 → src/infrastructure/photos/index.ts',
  ]);
});

test('architecture audit follows two type re-exports via an aliased platform index', t => {
  const { put, audit } = fixture(t);
  put('src/features/meals/screen.ts', 'import type { Value } from "@/ui/first";');
  put('src/ui/first/index.android.ts', 'export type { Value } from "../second";');
  put('src/ui/second.ts', 'export type { Value } from "../app/entry.ts";');
  assert.match(audit().join('\n'), /chain: src\/features\/meals\/screen.ts:1 → src\/ui\/first\/index.android.ts:1 → src\/ui\/second.ts:1 → src\/app\/entry.ts/);
});

test('architecture audit follows require through a Persistence intermediary', t => {
  const { put, audit } = fixture(t);
  put('src/infrastructure/persistence/db.ts', 'const helper = require("../helper");');
  put('src/infrastructure/helper.ts', 'export * from "@/app/entry";');
  assert.match(audit().join('\n'), /chain: src\/infrastructure\/persistence\/db.ts:1 → src\/infrastructure\/helper.ts:1 → src\/app\/entry.ts/);
});

test('architecture audit permits composition, external npm imports and a local cycle', t => {
  const { put, audit } = fixture(t);
  put('src/app/composition.ts', 'import "@/infrastructure/photos";');
  put('node_modules/example-lib/package.json', JSON.stringify({types: 'index.d.ts'}));
  put('node_modules/example-lib/index.d.ts', 'export declare const value: number;');
  put('src/features/meals/screen.ts', 'import "example-lib"; import "@/ui/first";');
  put('src/ui/first.ts', 'export * from "./second";');
  put('src/ui/second.ts', 'export * from "./first";');
  assert.deepEqual(audit(), []);
  put('src/ui/second.ts', 'export * from "./first"; export * from "@/app/entry";');
  assert.equal(audit().length, 1);
});

test('architecture audit reports unresolved internal paths and aliases reached through a barrel', t => {
  const { put, audit } = fixture(t);
  put('src/features/meals/screen.ts', 'import "@/ui/index";');
  put('src/ui/index.ts', 'export * from "./missing";\nexport * from "@/app/missing";');
  assert.deepEqual(audit(), [
    'src/ui/index.ts:1 src/features/ → unresolved: unresolved internal dependency "./missing"; chain: src/features/meals/screen.ts:1 → src/ui/index.ts:1 → (unresolved)',
    'src/ui/index.ts:2 src/features/ → unresolved: unresolved internal dependency "@/app/missing"; chain: src/features/meals/screen.ts:1 → src/ui/index.ts:2 → (unresolved)',
  ]);
});

test('architecture audit permits Application as the first exit from Features', t => {
  const { put, audit } = fixture(t);
  put('src/features/meals/screen.ts', 'import "./viewModel";');
  put('src/features/meals/viewModel.ts', 'import "@/application/useCase";');
  put('src/application/useCase.ts', 'export * from "@/infrastructure/photos";');
  assert.deepEqual(audit(), []);
});

test('architecture audit distinguishes approved and bypass routes to the same Application module', t => {
  const { put, audit } = fixture(t);
  put('src/features/meals/screen.ts', 'import "@/application/useCase";\nimport "@/ui/barrel";');
  put('src/ui/barrel.ts', 'export * from "@/application/useCase";');
  put('src/application/useCase.ts', 'export * from "@/infrastructure/photos";');
  assert.deepEqual(audit(), [
    'src/application/useCase.ts:1 src/features/ → src/infrastructure/: forbidden dependency "@/infrastructure/photos" resolves to src/infrastructure/photos/index.ts; chain: src/features/meals/screen.ts:2 → src/ui/barrel.ts:1 → src/application/useCase.ts:1 → src/infrastructure/photos/index.ts',
  ]);
});

test('architecture audit still forbids reaching App through an approved Application entry', t => {
  const { put, audit } = fixture(t);
  put('src/features/meals/screen.ts', 'import "@/application/useCase";');
  put('src/application/useCase.ts', 'export * from "@/infrastructure/photos";');
  put('src/infrastructure/photos/index.ts', 'export * from "@/app/entry";');
  assert.match(audit().join('\n'), /chain: src\/features\/meals\/screen.ts:1 → src\/application\/useCase.ts:1 → src\/infrastructure\/photos\/index.ts:1 → src\/app\/entry.ts/);
});

test('production replacements: real project passes; missing stub, missing route or missing used export fail', t => {
  assert.deepEqual(auditProductionReplacements(fileURLToPath(new URL('..', import.meta.url))), []);
  const { dir, cleanup } = makeTempDir('replacement-audit-');
  t.after(cleanup);
  const put = (file: string, contents: string) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), contents); };
  const entries = Object.entries(productionReplacements);
  put('metro.config.js', entries.map(([, to]) => `'${to}'`).join('\n'));
  for (const [from, to] of entries) { put(from, 'export const real = 1; export const devOnly = 2;'); put(to, 'export const real = 1;'); }
  put('src/app/user.ts', "import { real } from '../infrastructure/deepseek/transportGate.ts';\nexport const x = real;");
  assert.deepEqual(auditProductionReplacements(dir), [], '只被替换模块使用的 devOnly 不要求桩提供');
  put('src/app/user.ts', "import { real, devOnly } from '../infrastructure/deepseek/transportGate.ts';\nexport const x = real + devOnly;");
  assert.match(auditProductionReplacements(dir).join('\n'), /productionTransportGate\.ts: missing exports imported from .*transportGate\.ts: devOnly/);
  put('metro.config.js', '');
  assert.match(auditProductionReplacements(dir).join('\n'), /does not route src\/infrastructure\/deepseek\/transportGate\.ts/);
  rmSync(join(dir, 'src/infrastructure/deepseek/productionTransportGate.ts'));
  assert.match(auditProductionReplacements(dir).join('\n'), /productionTransportGate\.ts: production replacement for .* is missing/);
});
