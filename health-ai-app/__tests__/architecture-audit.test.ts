import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  auditArchitecture, auditProductionReplacements, auditTransactionNestingSource, productionReplacements,
} from '../scripts/architecture-audit.ts';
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

for (const [method, deriveSibling] of [
  ['transaction', 'owner.dbSource.openScope()'],
  ['readTransaction', 'createDatabaseScope(owner.dbSource)'],
]) {
  test(`transaction audit rejects same-source reads in a default parameter's ${method} callback`, () => {
    const source = `
      function setup(owner) {
        const alias = owner;
        const sibling = ${deriveSibling};
        function start(pending = alias.dbSource.openScope().${method}(async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await sibling.getFirstAsync('SELECT 2');
        })) { return pending; }
      }
    `;
    assert.deepEqual(auditTransactionNestingSource('defaultParameter.ts', source), [
      'defaultParameter.ts:7 nested source "sibling" of "alias.dbSource" access inside transaction callback; use the tx executor instead',
    ]);
  });

  test(`transaction audit allows tx-only default parameter ${method} callbacks and outside reads`, () => {
    const source = `
      async function setup(owner) {
        const alias = owner;
        const sibling = ${deriveSibling};
        const start = (pending = alias.dbSource.openScope().${method}(async tx => {
          const exec = tx;
          await Promise.all([exec.getFirstAsync('SELECT 1')]);
        })) => pending;
        await start();
        await sibling.getFirstAsync('SELECT 2');
      }
    `;
    assert.deepEqual(auditTransactionNestingSource('defaultParameter.ts', source), []);
  });
}

test('transaction audit resolves a default parameter alias in its own function scope', () => {
  const source = `
    function setup(owner, independentOwner) {
      const alias = independentOwner;
      const sibling = owner.dbSource.openScope();
      function start(alias = owner, pending = alias.dbSource.openScope().transaction(async tx => {
        await Promise.all([tx.getFirstAsync('SELECT 1')]);
        await sibling.getFirstAsync('SELECT 2');
      })) { return pending; }
    }
  `;
  assert.deepEqual(auditTransactionNestingSource('parameterAlias.ts', source), [
    'parameterAlias.ts:7 nested source "sibling" of "alias.dbSource" access inside transaction callback; use the tx executor instead',
  ]);
});

for (const method of ['transaction', 'readTransaction']) {
  test(`transaction audit distinguishes explicit tx from the executor default in ${method}`, () => {
    const source = (argument: string) => `
      async function readEntries(db) {
        function fetchEntry(executor = db) {
          return executor.getFirstAsync('SELECT 7 AS value');
        }
        await db.${method}(async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await fetchEntry(${argument});
        });
        await fetchEntry();
      }
    `;
    assert.deepEqual([
      auditTransactionNestingSource('executorDefault.ts', source('tx')),
      auditTransactionNestingSource('executorDefault.ts', source('')),
    ], [
      [],
      ['executorDefault.ts:8 closure "fetchEntry()" accesses outer "db" inside transaction callback; pass tx instead'],
    ]);
  });

  test(`transaction audit resolves reassigned executors and chained defaults in ${method}`, () => {
    const source = (body: string) => `
      async function readEntries(db) {
        const fetchEntry = (executor = db) => executor.getFirstAsync('SELECT 7 AS value');
        const forward = (first = db, executor = first) => fetchEntry(executor);
        await db.${method}(async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          ${body}
        });
      }
    `;
    assert.deepEqual([
      auditTransactionNestingSource('reassignedExecutor.ts', source('let executor = tx; executor = undefined; await fetchEntry(executor);')),
      auditTransactionNestingSource('afterCall.ts', source('let executor = tx; await fetchEntry(executor); executor = undefined;')),
      auditTransactionNestingSource('arrayAssignment.ts', source('let executor = tx; [executor] = [undefined]; await fetchEntry(executor);')),
      auditTransactionNestingSource('chainedDefaults.ts', source('await forward(tx);')),
    ], [
      ['reassignedExecutor.ts:7 closure "fetchEntry()" accesses outer "db" inside transaction callback; pass tx instead'],
      [],
      ['arrayAssignment.ts:7 closure "fetchEntry()" accesses outer "db" inside transaction callback; pass tx instead'],
      [],
    ]);
  });
}

test('transaction audit follows a forwarded tx while retaining omitted defaults and direct outer reads', () => {
  const source = `
    async function readEntries(db) {
      const fetchEntry = (executor = db) => executor.getFirstAsync('SELECT 1');
      const forward = (executor = db) => fetchEntry(executor);
      const useDefault = (executor = db) => fetchEntry();
      const useOuter = (executor = db) => Promise.all([executor.getFirstAsync('SELECT 1'), db.getFirstAsync('SELECT 2')]);
      await db.transaction(async tx => {
        const alias = tx;
        await forward(alias);
        await useDefault(alias);
        await useOuter(alias);
      });
    }
  `;
  assert.deepEqual(auditTransactionNestingSource('forwardedTx.ts', source), [
    'forwardedTx.ts:10 closure "useDefault()" accesses outer "db" inside transaction callback; pass tx instead',
    'forwardedTx.ts:11 closure "useOuter()" accesses outer "db" inside transaction callback; pass tx instead',
  ]);
});

for (const method of ['transaction', 'readTransaction']) {
  test(`transaction audit follows a destructured default object in ${method}`, () => {
    const source = (calls: string) => `
      async function setup(owner, independentOwner) {
        const sibling = owner.dbSource.openScope();
        function start({ alias } = { alias: owner }, pending = alias.dbSource.openScope().${method}(async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await sibling.getFirstAsync('SELECT 2');
        })) { return pending; }
        ${calls}
        await sibling.getFirstAsync('SELECT 3');
      }
    `;
    const warning = 'defaultObject.ts:6 nested source "sibling" of "alias.dbSource" access inside transaction callback; use the tx executor instead';
    assert.deepEqual([
      auditTransactionNestingSource('defaultObject.ts', source('await start({ alias: independentOwner });')),
      auditTransactionNestingSource('defaultObject.ts', source('await start();')),
      auditTransactionNestingSource('defaultObject.ts', source('await start({ alias: owner });')),
      auditTransactionNestingSource('defaultObject.ts', source('await start({ alias: independentOwner }); await start();')),
      auditTransactionNestingSource('defaultObject.ts', source('')),
    ], [[], [warning], [warning], [warning], [warning]]);
  });

  test(`transaction audit finds a same-source handle through a destructured default in ${method}`, () => {
    const source = `
      function setup(owner) {
        const sibling = owner.dbSource.openScope();
        function start({ alias = owner } = {}, pending = alias.dbSource.openScope().${method}(async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await sibling.getFirstAsync('SELECT 2');
        })) { return pending; }
      }
    `;
    assert.deepEqual(auditTransactionNestingSource('destructuredDefault.ts', source), [
      'destructuredDefault.ts:6 nested source "sibling" of "alias.dbSource" access inside transaction callback; use the tx executor instead',
    ]);
  });

  test(`transaction audit finds a same-source handle in a default function passed to ${method}`, () => {
    const source = `
      function setup(owner) {
        const sibling = createDatabaseScope(owner.dbSource);
        function start(work = async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await sibling.getFirstAsync('SELECT 2');
        }, pending = owner.dbSource.openScope().${method}(work)) { return pending; }
      }
    `;
    assert.deepEqual(auditTransactionNestingSource('defaultCallback.ts', source), [
      'defaultCallback.ts:6 nested source "sibling" of "owner.dbSource" access inside transaction callback; use the tx executor instead',
    ]);
  });

  test(`transaction audit selects the supplied callback instead of the default in ${method}`, () => {
    const source = (calls: string, fallback = 'defaultWork') => `
      async function setup(db) {
        const defaultWork = async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await db.getFirstAsync('SELECT 2');
        };
        const safeWork = async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
        };
        const start = (work = ${fallback}, pending = db.${method}(work)) => pending;
        ${calls}
        await db.getFirstAsync('SELECT 3');
      }
    `;
    const warning = 'callbackChoice.ts:5 nested outer "db" access inside transaction callback; use the tx executor instead';
    assert.deepEqual([
      auditTransactionNestingSource('callbackChoice.ts', source('await start(safeWork);')),
      auditTransactionNestingSource('callbackChoice.ts', source('await start();')),
      auditTransactionNestingSource('callbackChoice.ts', source('await start(safeWork); await start();')),
      auditTransactionNestingSource('callbackChoice.ts', source('const run = start; await run(safeWork);')),
      auditTransactionNestingSource('callbackChoice.ts', source('await start(undefined);')),
      auditTransactionNestingSource('callbackChoice.ts', source('await start(defaultWork);', 'safeWork')),
      auditTransactionNestingSource('callbackChoice.ts', source('register(start); await start(safeWork);')),
    ], [[], [warning], [warning], [], [warning], [warning], [warning]]);
  });

  test(`transaction audit resolves a callback parameter passed through an alias in ${method}`, () => {
    const source = (call: string, fallback: string) => `
      async function setup(db) {
        const unsafe = async tx => {
          await Promise.all([tx.getFirstAsync('SELECT 1')]);
          await db.getFirstAsync('SELECT 2');
        };
        const safe = async tx => { await tx.getFirstAsync('SELECT 1'); };
        const start = (work = ${fallback}) => {
          const callback = work;
          return db.${method}(callback);
        };
        await start(${call});
      }
    `;
    const warning = 'aliasedCallback.ts:5 nested outer "db" access inside transaction callback; use the tx executor instead';
    assert.deepEqual([
      auditTransactionNestingSource('aliasedCallback.ts', source('unsafe', 'safe')),
      auditTransactionNestingSource('aliasedCallback.ts', source('safe', 'unsafe')),
      auditTransactionNestingSource('aliasedCallback.ts', source('', 'unsafe')),
    ], [[warning], [], [warning]]);
  });
}

for (const method of ['transaction', 'readTransaction']) {
  test(`transaction audit includes captured aliases reassigned after ${method} is queued`, () => {
    const source = `
      async function queuedAlias(root, independentRoot) {
        const entry = root.openScope();
        const sibling = root.openScope();
        let alias = independentRoot.openScope();
        const pending = entry.${method}(async tx => {
          await tx.getFirstAsync('SELECT 1');
          await new Promise(resolve => setTimeout(resolve, 0));
          await alias.getFirstAsync('SELECT 2');
        });
        alias = sibling;
        await pending;
      }
      async function legitimate(root, independentRoot) {
        const entry = root.openScope();
        const sibling = root.openScope();
        await entry.${method}(async tx => {
          await new Promise(resolve => setTimeout(resolve, 0));
          await tx.getFirstAsync('SELECT 3');
        });
        await sibling.getFirstAsync('SELECT 4');
        await independentRoot.openScope().getFirstAsync('SELECT 5');
      }
    `;
    const hits = auditTransactionNestingSource('queuedAlias.ts', source);
    assert.equal(hits.length, 1);
    assert.match(hits[0]!, /nested source "alias" of "entry" access inside transaction callback/);
  });

  test(`transaction audit keeps same-source conditional aliases queued after ${method}`, () => {
    const source = `
      async function queuedAlias(root, independentRoot, flag) {
        const entry = root.openScope();
        const sibling = root.openScope();
        let alias = independentRoot.openScope();
        const pending = entry.${method}(async tx => {
          await tx.getFirstAsync('SELECT 1');
          await new Promise(resolve => setTimeout(resolve, 0));
          await alias.getFirstAsync('SELECT 2');
        });
        alias = flag ? sibling : independentRoot.openScope();
        await pending;
      }
      async function independentAliases(root, independentRoot, otherRoot, flag) {
        const entry = root.openScope();
        let alias = otherRoot.openScope();
        const pending = entry.${method}(async tx => {
          await new Promise(resolve => setTimeout(resolve, 0));
          await alias.getFirstAsync('SELECT 3');
        });
        alias = flag ? independentRoot.openScope() : otherRoot.openScope();
        await pending;
      }
    `;
    const hits = auditTransactionNestingSource('conditionalAlias.ts', source);
    assert.equal(hits.length, 1, '混合条件赋值保留同源分支，纯独立分支不得告警');
    assert.match(hits[0]!, /nested source "alias" of "entry" access inside transaction callback/);
  });

  test(`transaction audit does not infer ${method} completion across functions or replaced promises`, () => {
    const nestedFunction = `
      async function nestedAwait(root, independentRoot) {
        const entry = root.openScope();
        const sibling = root.openScope();
        let alias = independentRoot.openScope();
        const work = async tx => { await alias.getFirstAsync('SELECT 1'); };
        async function start() { await entry.${method}(work); }
        const running = start();
        alias = sibling;
        await running;
      }
    `;
    const replacedPromise = `
      async function replacedAwait(root, independentRoot) {
        const entry = root.openScope();
        const sibling = root.openScope();
        let alias = independentRoot.openScope();
        const work = async tx => { await alias.getFirstAsync('SELECT 1'); };
        let pending = entry.${method}(work);
        pending = Promise.resolve();
        await pending;
        alias = sibling;
      }
    `;
    const nestedHits = auditTransactionNestingSource('nestedCompletion.ts', nestedFunction);
    const replacedHits = auditTransactionNestingSource('replacedCompletion.ts', replacedPromise);
    assert.deepEqual([nestedHits.length, replacedHits.length], [1, 1], '跨函数 await 和替代 Promise 都不能证明原事务完成');
    assert.match(nestedHits[0]!, /nested source "alias" of "entry" access inside transaction callback/);
    assert.match(replacedHits[0]!, /nested source "alias" of "entry" access inside transaction callback/);
  });

  test(`transaction audit ignores aliases reassigned only after ${method} completion`, () => {
    const source = (call: string, reassignment: string) => `
      async function completedAlias(root, independentRoot) {
        const entry = root.openScope();
        const sibling = root.openScope();
        let alias = independentRoot.openScope();
        const work = async tx => {
          await tx.getFirstAsync('SELECT 1');
          await new Promise(resolve => setTimeout(resolve, 0));
          await alias.getFirstAsync('SELECT 2');
        };
        ${call}
        ${reassignment}
      }
    `;
    const direct = auditTransactionNestingSource('directCompletion.ts', source(
      `await entry.${method}(work);`, 'alias = sibling;',
    ));
    const saved = auditTransactionNestingSource('savedCompletion.ts', source(
      `const pending = entry.${method}(work); await pending;`, 'alias = sibling;',
    ));
    const directIf = auditTransactionNestingSource('directIfCompletion.ts', source(
      `await entry.${method}(work);`, 'if (alias) { alias = sibling; }',
    ));
    const savedIf = auditTransactionNestingSource('savedIfCompletion.ts', source(
      `const pending = entry.${method}(work); await pending;`, 'if (alias) { alias = sibling; }',
    ));
    const early = auditTransactionNestingSource('earlyReassignment.ts', source(
      `const pending = entry.${method}(work); alias = sibling; await pending;`, '',
    ));
    assert.deepEqual([direct.length, saved.length, directIf.length, savedIf.length, early.length], [0, 0, 0, 0, 1]);
    assert.match(early[0]!, /nested source "alias" of "entry" access inside transaction callback/);
  });
}

test('transaction audit terminates on recursive property aliases in tx-only callbacks', () => {
  const source = `
    async function write(db, folder) {
      await db.transaction(async tx => {
        while (folder.parent) folder = folder.parent;
        const exec = tx;
        await exec.runAsync('UPDATE folders SET visited=1 WHERE id=?', [folder.id]);
      });
    }
    async function read(db, folder, previous) {
      await db.readTransaction(async tx => {
        if (folder.parent) previous = folder.parent;
        if (previous.parent) folder = previous.parent;
        await tx.getFirstAsync('SELECT id FROM folders WHERE id=?', [folder.id]);
      });
    }
  `;
  const auditUrl = new URL('../scripts/architecture-audit.ts', import.meta.url);
  const audit = spawnSync(process.execPath, [
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--input-type=module', '--eval',
    `import { auditTransactionNestingSource } from ${JSON.stringify(auditUrl.href)};
     console.log(JSON.stringify(auditTransactionNestingSource('folder.ts', ${JSON.stringify(source)})));`,
  ], { encoding: 'utf8', timeout: 1000, killSignal: 'SIGKILL' });
  assert.ifError(audit.error);
  assert.equal(audit.status, 0, audit.stderr);
  assert.deepEqual(JSON.parse(audit.stdout), []);
});

test('production replacements: real project passes; missing stub, missing route or missing used export fail', t => {
  assert.deepEqual(auditProductionReplacements(fileURLToPath(new URL('..', import.meta.url))), []);
  const { dir, cleanup } = makeTempDir('replacement-audit-');
  t.after(cleanup);
  const put = (file: string, contents: string) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), contents); };
  const entries = Object.entries(productionReplacements);
  put('metro.config.js', entries.map(([, to]) => `'${to}'`).join('\n'));
  for (const [from, to] of entries) { put(from, 'export const real = 1; export const devOnly = 2;'); put(to, 'export const real = 1;'); }
  put('src/app/user.ts', "import { real } from '../features/nativeTest/NativeTestScreen.tsx';\nexport const x = real;");
  assert.deepEqual(auditProductionReplacements(dir), [], '只被替换模块使用的 devOnly 不要求桩提供');
  put('src/app/user.ts', "import { real, devOnly } from '../features/nativeTest/NativeTestScreen.tsx';\nexport const x = real + devOnly;");
  assert.match(auditProductionReplacements(dir).join('\n'), /nativeTestDisabled\.tsx: missing exports imported from .*NativeTestScreen\.tsx: devOnly/);
  put('metro.config.js', '');
  assert.match(auditProductionReplacements(dir).join('\n'), /does not route src\/features\/nativeTest\/NativeTestScreen\.tsx/);
  rmSync(join(dir, 'src/features/nativeTestDisabled.tsx'));
  assert.match(auditProductionReplacements(dir).join('\n'), /nativeTestDisabled\.tsx: production replacement for .* is missing/);
});
