import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { auditArchitecture } from '../scripts/architecture-audit.ts';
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
  put(file, source);
  assert.deepEqual(audit(), []);
  put(file, "import { getAndroidPhotoTemp } from '../../infrastructure/photos/androidPhotoTemp.ts';\n" + source);
  assert.deepEqual(audit(), [
    `${file}:1 src/features/ → src/infrastructure/: forbidden dependency "../../infrastructure/photos/androidPhotoTemp.ts" resolves to src/infrastructure/photos/androidPhotoTemp.ts`,
  ]);
});
