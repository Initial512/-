// 解析 run-coldstarts.sh 的日志：冷启动各阶段、SQL 次数/耗时、文件操作、JS 线程阻塞。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
export function parseRun(text) {
  const t0 = Number(/T0 (\d+)/.exec(text)?.[1]);
  const total = Number(/TotalTime: (\d+)/.exec(text)?.[1]);
  const parts = new Map();
  for (const m of text.matchAll(/QSJ_PERF (\w+) (\d+)\/(\d+) (.*)$/gm)) parts.set(Number(m[2]), m[4]);
  if (!parts.size) return null;
  const p = JSON.parse([...parts.keys()].sort((a, b) => a - b).map(k => parts.get(k)).join(''));
  return { t0, total, ...p };
}
const CATS = [
  ['migrate', /^(PRAGMA (journal_mode|foreign_keys|secure_delete)|CREATE TABLE IF NOT EXISTS schema_migrations|SELECT MAX\(version\))/],
  ['statusSweep', /^UPDATE meals SET status = CASE/],
  ['recoverJobs', /delivery_uncertain|^UPDATE ai_jobs SET state = '(failed_final|queued)', locked_at = NULL|^SELECT DISTINCT meal_id FROM ai_jobs WHERE state='processing'/],
  ['pendingAppendScan', /^SELECT DISTINCT j\.meal_id FROM ai_jobs j JOIN meals m|append_photo:v1:%'.*pending|^WITH candidates AS/],
  ['descriptions', /^UPDATE meals SET user_description = NULL/],
  ['taskText', /^UPDATE ai_jobs SET result_json = CASE/],
  ['retention', /meal_retention_last_run_v1|^SELECT m\.id FROM meals m WHERE m\.deleted_at IS NOT NULL/],
  ['orphanRefs', /^SELECT relative_path FROM meal_photos WHERE status != 'deleted'$/],
  ['retakes', /retake_operations/],
  ['maintMarker', /c7_|c6_|photo_orphan|meal_status_sweep|deleted_text_cleanup/],
];
export const cat = (s) => (CATS.find(([, re]) => re.test(s)) ?? ['other'])[0];
export function summarize(run) {
  const m = run.marks;
  const ready = m.ready, inter = m.home_interactive, done = m.maintenance_done;
  const win = (t) => t < ready ? 'preReady' : t < inter ? 'readyToInteractive' : 'afterInteractive';
  const sqlBy = {};
  for (const e of run.sql) {
    const k = `${win(e.t)}`;
    sqlBy[k] ??= { n: 0, ms: 0 };
    sqlBy[k].n++; sqlBy[k].ms += e.d;
  }
  const cats = {};
  for (const e of run.sql) { const c = cat(e.s); cats[c] ??= { n: 0, ms: 0, rows: 0, changes: 0 }; cats[c].n++; cats[c].ms += e.d; cats[c].rows += e.r; cats[c].changes += e.c ?? 0; }
  const files = {};
  for (const e of run.files) { files[e.s] ??= { n: 0, ms: 0, items: 0 }; files[e.s].n++; files[e.s].ms += e.d; files[e.s].items += e.r; }
  return {
    amTotal: run.total,
    toJs: m.js_start - run.t0,
    composition: m.deps_ready - m.boot_start,
    dbPrepare: (m.dataset_migrated ?? m.deps_ready) - (m.dataset_open ?? m.boot_start),
    datasetSelectPrepare: m.dataset_migrated - m.account_restored,
    accountRestore: m.account_restored - m.account_restore,
    clear: m.clear_resumed - m.deps_ready,
    recover: m.recovered - m.clear_resumed,
    prepare: m.startup_prepared - m.recovered,
    toReady: ready - run.t0,
    toInteractive: inter - run.t0,
    readyToInteractive: inter - ready,
    readyToPublished: (m.home_published ?? inter) - ready,
    maintenanceAfterReady: done - ready,
    maintenanceEndVsInteractive: done - inter,
    lagMax: run.lagMax, lagTotal: run.lagTotal,
    sqlBy, cats, files,
  };
}
export const pct = (vals, p) => { const v = [...vals].sort((a, b) => a - b); return v[Math.max(0, Math.ceil(v.length * p) - 1)]; };
if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const [dir, prefix, skip = '0'] = process.argv.slice(2);
  const files = readdirSync(dir).filter(f => f.startsWith(prefix + '-') && f.endsWith('.log')).sort();
  const runs = files.map(f => parseRun(readFileSync(join(dir, f), 'utf8'))).filter(Boolean).slice(Number(skip)).map(summarize);
  const keys = ['amTotal', 'toJs', 'dbPrepare', 'datasetSelectPrepare', 'accountRestore', 'composition', 'clear', 'recover', 'prepare', 'toReady', 'toInteractive', 'readyToPublished', 'readyToInteractive', 'maintenanceAfterReady', 'maintenanceEndVsInteractive', 'lagMax', 'lagTotal'];
  const out = { scenario: prefix, n: runs.length };
  for (const k of keys) out[k] = [pct(runs.map(r => r[k]), 0.5), pct(runs.map(r => r[k]), 0.95)].map(x => Math.round(x * 10) / 10);
  const agg = (pick) => { const o = {}; for (const r of runs) for (const [k, v] of Object.entries(pick(r))) { o[k] ??= {}; for (const [f, x] of Object.entries(v)) (o[k][f] ??= []).push(x); } for (const k in o) for (const f in o[k]) { const xs = o[k][f]; xs.push(...Array(runs.length - xs.length).fill(0)); o[k][f] = [pct(xs, 0.5), pct(xs, 0.95)].map(x => Math.round(x * 100) / 100); } return o; };
  out.sqlBy = agg(r => r.sqlBy); out.cats = agg(r => r.cats); out.files = agg(r => r.files);
  console.log(JSON.stringify(out, null, 1));
}
