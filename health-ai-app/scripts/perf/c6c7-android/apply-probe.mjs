// 在临时构建目录中注入 C6/C7 探针；任一锚点缺失或重复即失败，避免静默测错版本。
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const [stage] = process.argv.slice(2);
if (!stage) throw new Error('usage: apply-probe.mjs <stage-dir>');
const here = fileURLToPath(new URL('.', import.meta.url));
copyFileSync(join(here, 'perfProbe.ts.txt'), join(stage, 'src/app/perfProbe.ts'));
function patch(rel, edits) {
  const path = join(stage, rel);
  let text = readFileSync(path, 'utf8');
  for (const [anchor, replacement] of edits) {
    const count = text.split(anchor).length - 1;
    if (count !== 1) throw new Error(`${rel}: anchor found ${count} times: ${anchor.slice(0, 60)}`);
    text = text.replace(anchor, replacement);
  }
  writeFileSync(path, text);
}
patch('index.ts', [["import { registerRootComponent } from 'expo';", "import './src/app/perfProbe.ts';\nimport { registerRootComponent } from 'expo';"]]);
patch('src/infrastructure/persistence/expoSqlite.ts', [
  ["import { migrate } from './migrations.ts';", "import { migrate } from './migrations.ts';\nimport { probeSql } from '../../app/perfProbe.ts';"],
  ['createSerializedDatabase(wrap(raw))', 'createSerializedDatabase(probeSql(wrap(raw)))'],
]);
patch('src/bootstrap/composition.ts', [
  ["import { expoFileOps } from '../infrastructure/photos/expoFileOps.ts';", "import { expoFileOps } from '../infrastructure/photos/expoFileOps.ts';\nimport { probeFiles } from '../app/perfProbe.ts';"],
  ['files: scoped?.files ?? expoFileOps,', 'files: probeFiles(scoped?.files ?? expoFileOps),'],
]);
patch('src/app/useAppBoot.ts', [
  ["import { initialAppRoute } from './startup.ts';", "import { initialAppRoute } from './startup.ts';\nimport { perfMark, perfReady, perfMaintenanceDone, perfNonHomeReady } from './perfProbe.ts';"],
  ['const d = await retryLocal(createAppDeps, () => !cancelled);', "perfMark('boot_start'); const d = await retryLocal(createAppDeps, () => !cancelled); perfMark('deps_ready');"],
  ['const cleared = await resumeDataClear(d);', "const cleared = await resumeDataClear(d); perfMark('clear_resumed');"],
  ['const recovered = await recoverOnStartup(d);', "const recovered = await recoverOnStartup(d); perfMark('recovered');"],
  ['const startup = await retryLocal(() => prepareStartupState(d), () => !cancelled);', "const startup = await retryLocal(() => prepareStartupState(d), () => !cancelled); perfMark('startup_prepared');"],
  ['setReady(true);', "setReady(true); perfReady(); if (route.name !== 'home') perfNonHomeReady();"],
  ["logger.info('startup.recovery', { recovered, ...m })", "(logger.info('startup.recovery', { recovered, ...m }), perfMaintenanceDone())"],
]);
patch('src/app/useLocalSnapshot.ts', [
  ["import { loadHomeJobStatus, loadLocalSnapshot, type LocalSnapshot } from '../application/homeSnapshot.ts';", "import { loadHomeJobStatus, loadLocalSnapshot, type LocalSnapshot } from '../application/homeSnapshot.ts';\nimport { perfHomePublished } from './perfProbe.ts';"],
  ["showDashboard(snapshot.dashboard.status === 'fulfilled' ? { kind: 'ready', data: snapshot.dashboard.value } : { kind: 'error' });",
   "showDashboard(snapshot.dashboard.status === 'fulfilled' ? { kind: 'ready', data: snapshot.dashboard.value } : { kind: 'error' }); if (snapshot.dashboard.status === 'fulfilled') perfHomePublished();"],
]);
console.log('probe applied');
// 托管版离线验收：保留当前 AccountBoundary → DatasetRegistry → useAppBoot 的调用链。
// 仅此临时 perf 包识别为 hosted UI；生产 accountFlags / 认证 / 派发文件均不写回。
patch('src/config/accountFlags.ts', [
  ["export function isManagedGatewayBuild(applicationId: string | null) {", "export function isManagedGatewayBuild(applicationId: string | null) {\n  if (applicationId === 'com.aihealth.mvp.perftest') return true;"],
]);
patch('src/infrastructure/accounts/nativeRuntime.ts', [
  ["import { migrate } from '../persistence/migrations.ts';", "import { migrate } from '../persistence/migrations.ts';\nimport { probeSql, perfMark } from '../../app/perfProbe.ts';"],
  ["new AccountSession(accountApiUrl() ? createAccountHttp(accountApiUrl()) : syntheticAccounts, expoSecureStorage)", "new AccountSession(syntheticAccounts, expoSecureStorage)"],
  ["const registry = new DatasetRegistry(createSerializedDatabase(wrap(raw)), () => Crypto.randomUUID());", "const registry = new DatasetRegistry(createSerializedDatabase(probeSql(wrap(raw))), () => 'perf-dataset-0001');"],
  ["db: guarded(createSerializedDatabase(wrap(raw)), lease)", "db: guarded(createSerializedDatabase(probeSql(wrap(raw))), lease)"],
  ["try { await migrate(createSerializedDatabase(wrap(raw))); }", "try { perfMark('dataset_open'); await migrate(createSerializedDatabase(probeSql(wrap(raw)))); perfMark('dataset_migrated'); }"],
  ["export function initializeAccountRegistry(): Promise<DatasetRegistry> {", `// Synthetic test identity, not a real account; no network and no production credentials.
const perfRestore = accountSession.restore.bind(accountSession);
accountSession.restore = async () => {
  perfMark('account_restore');
  await perfRestore();
  if (!accountSession.state.user) {
    try { await accountSession.register('startup-perf@example.invalid', 'Synthetic-Perf-Only-2026'); }
    catch { await accountSession.login('startup-perf@example.invalid', 'Synthetic-Perf-Only-2026'); }
  }
  perfMark('account_restored');
};
export function initializeAccountRegistry(): Promise<DatasetRegistry> {`],
]);
patch('src/bootstrap/composition.ts', [
  ["export async function isOnlineNow(): Promise<boolean> {", "export async function isOnlineNow(): Promise<boolean> { return false; /* Offline perf build. */\n"],
]);
patch('src/app/perfProbe.ts', [
  ["const T0 = Date.now();", `// Fail closed for all accidental network paths. SyntheticAccountBackend does not use fetch.
globalThis.fetch = async () => { throw new Error('offline_perf_network_blocked'); };
const T0 = Date.now();`],
]);
