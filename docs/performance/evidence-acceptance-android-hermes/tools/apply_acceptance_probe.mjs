// Apply instrumentation only to a disposable staging copy. Every patch fails if its production
// anchor is missing or ambiguous, preventing silently measuring a different startup path.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [stage] = process.argv.slice(2);
if (!stage) throw new Error('usage: apply_acceptance_probe.mjs <stage-dir>');
const here = fileURLToPath(new URL('.', import.meta.url));
copyFileSync(join(here, 'AcceptanceProbe.ts'), join(stage, 'src/app/acceptanceProbe.ts'));

function patch(rel, edits) {
  const path = join(stage, rel);
  let text = readFileSync(path, 'utf8');
  for (const [anchor, replacement] of edits) {
    const count = text.split(anchor).length - 1;
    if (count !== 1) throw new Error(`${rel}: anchor found ${count} times: ${anchor.slice(0, 70)}`);
    text = text.replace(anchor, replacement);
  }
  writeFileSync(path, text);
}

patch('index.ts', [["import { registerRootComponent } from 'expo';",
  "import './src/app/acceptanceProbe.ts';\nimport { registerRootComponent } from 'expo';"]]);
patch('src/infrastructure/persistence/expoSqlite.ts', [
  ["import { migrate } from './migrations.ts';", "import { migrate } from './migrations.ts';\nimport { probeSql } from '../../app/acceptanceProbe.ts';"],
  ['createDatabaseRoot(wrap(raw))', 'createDatabaseRoot(probeSql(wrap(raw)))'],
]);
patch('src/app/useAppBoot.ts', [
  ["import { initialAppRoute } from './startup.ts';", "import { initialAppRoute } from './startup.ts';\nimport { perfMark, perfReady, perfMaintenanceDone, perfNonHomeReady } from './acceptanceProbe.ts';"],
  ['const d = await retryLocal(createAppDeps, () => !cancelled);', "perfMark('boot_start'); const d = await retryLocal(createAppDeps, () => !cancelled); perfMark('deps_ready');"],
  ['const cleared = await resumeDataClear(d);', "const cleared = await resumeDataClear(d); perfMark('clear_resumed');"],
  ['await recoverOnStartup(d);', "await recoverOnStartup(d); perfMark('recovered');"],
  ["        if (cancelled) return;\n        // Read the initial home snapshot before mounting UI that would immediately be replaced.",
   "        perfMark('startup_prepared');\n        if (cancelled) return;\n        // Read the initial home snapshot before mounting UI that would immediately be replaced."],
  ['setReady(true);', "setReady(true); perfReady(); if (route.name !== 'home') perfNonHomeReady();"],
  [".then(m => logger.info('startup.recovery', m))", ".then(m => { logger.info('startup.recovery', m); perfMaintenanceDone(); })"],
]);
patch('src/app/useLocalSnapshot.ts', [
  ["import { loadHomeJobStatus, loadLocalSnapshot, type LocalSnapshot } from '../application/homeSnapshot.ts';", "import { loadHomeJobStatus, loadLocalSnapshot, type LocalSnapshot } from '../application/homeSnapshot.ts';\nimport { perfHomePublished } from './acceptanceProbe.ts';"],
  ["showDashboard(snapshot.dashboard.status === 'fulfilled' ? { kind: 'ready', data: snapshot.dashboard.value } : { kind: 'error' });",
   "showDashboard(snapshot.dashboard.status === 'fulfilled' ? { kind: 'ready', data: snapshot.dashboard.value } : { kind: 'error' }); if (snapshot.dashboard.status === 'fulfilled') perfHomePublished();"],
]);
patch('src/infrastructure/accounts/nativeRuntime.ts', [
  ["import { migrate } from '../persistence/migrations.ts';", "import { migrate } from '../persistence/migrations.ts';\nimport { probeSql, perfMark } from '../../app/acceptanceProbe.ts';"],
  ["new DatasetRegistry(createDatabaseRoot(wrap(raw)), () => Crypto.randomUUID())", "new DatasetRegistry(createDatabaseRoot(probeSql(wrap(raw))), () => Crypto.randomUUID())"],
  ["const root = createDatabaseRoot(wrap(raw));", "const root = createDatabaseRoot(probeSql(wrap(raw)));"],
  ["  try {\n    await migrate(root);", "  try {\n    perfMark('dataset_open'); await migrate(root); perfMark('dataset_migrated');"],
]);
patch('src/config/accountFlags.ts', [
  ["export function isManagedGatewayBuild(applicationId: string | null) {", "export function isManagedGatewayBuild(applicationId: string | null) {\n  if (applicationId === 'com.aihealth.mvp.acceptance') return true;"],
]);
console.log('acceptance probe applied');
