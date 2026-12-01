/**
 * 冷启动任务恢复预检的单语句成本（node:sqlite，不经 React / 串行队列）。
 * 比较三种形态：基线的三条只读 SQL、a1824a5 的「一条带镜像判断」、dce4a02 的「一条短预检 + 按需镜像判断」。
 * 每次都重新 prepare，与 expo-sqlite 每次调用都要编译语句的情况一致；另给出复用 prepare 的对照。
 * 用法（在候选检出的 health-ai-app 目录）：
 *   node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON ../docs/performance/evidence-p2-10-managed-cold-start/precheck-micro.ts
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDatabaseRoot, createDatabaseScope, type SqlExecutor, type SqlValue } from '../../../health-ai-app/src/infrastructure/persistence/sqlDatabase.ts';
import { migrate } from '../../../health-ai-app/src/infrastructure/persistence/migrations.ts';
import { MEAL_STATUS_DRIFT } from '../../../health-ai-app/src/infrastructure/persistence/mealStatusSync.ts';

const BASE_NOW = Date.UTC(2026, 9, 26, 12, 0, 0);
const dir = mkdtempSync(join(tmpdir(), 'p2-10-precheck-'));
const raw = new DatabaseSync(join(dir, 'micro.sqlite'));
const exec: SqlExecutor = {
  execAsync: async (sql) => { raw.exec(sql); },
  runAsync: async (sql, params: SqlValue[] = []) => ({ changes: Number(raw.prepare(sql).run(...params).changes) }),
  getFirstAsync: async <T>(sql: string, params: SqlValue[] = []) => (raw.prepare(sql).get(...params) as T | undefined) ?? null,
  getAllAsync: async <T>(sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as T[],
};

try {
  const root = createDatabaseRoot(exec);
  await migrate(root);
  const db = createDatabaseScope(root);
  await db.runAsync("INSERT INTO app_settings(key,value) SELECT 'startup_meal_status_repair_v1', MAX(version) FROM schema_migrations");
  // 90 天 × 3 餐的已完成历史，与 managed-coldstart.bench.tsx「已有数据」组同量级；无在途任务。
  await db.transaction(async (tx) => {
    for (let d = 0; d < 90; d += 1) for (let m = 0; m < 3; m += 1) {
      const id = `meal-${d}-${m}`;
      const at = BASE_NOW - d * 86_400_000 - m * 3_600_000;
      await tx.runAsync(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at)
        VALUES(?,?,?,480,'2026-10-26','lunch','completed',1,?,?)`, [id, `op-${id}`, at, at, at]);
      await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
        VALUES(?,?,?,?,1,1,1,'camera','local_saved',?)`, [`p-${id}`, id, `photos/${id}.jpg`, '0'.repeat(64), at]);
      await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,created_at,updated_at)
        VALUES(?,?,'recognize_photo',?,?,'completed',1,'v2',?,?)`, [`j-${id}`, `init:${id}`, id, `p-${id}`, at, at]);
    }
  });

  const localOnly = "NOT EXISTS (SELECT 1 FROM app_settings s WHERE s.key='ai_gateway_operation:'||ai_jobs.id)";
  const stale = `SELECT DISTINCT meal_id FROM ai_jobs WHERE state='processing' AND locked_at<=? AND ${localOnly}`;
  const active = "SELECT DISTINCT meal_id FROM ai_jobs WHERE state IN ('queued','processing','retry_wait')";
  const repair = 'SELECT (SELECT COALESCE(MAX(version),0) FROM schema_migrations) AS version, (SELECT value FROM app_settings WHERE key=?) AS done';
  const head = `SELECT (SELECT COALESCE(MAX(version),0) FROM schema_migrations) AS version,
      (SELECT value FROM app_settings WHERE key=?) AS done,
      (SELECT json_group_array(meal_id) FROM (${stale})) AS stale,
      (SELECT json_group_array(meal_id) FROM (${active})) AS active`;
  const withDrift = `${head},
      EXISTS (SELECT 1 FROM meals WHERE deleted_at IS NULL AND id IN (${active}) AND ${MEAL_STATUS_DRIFT}) AS drift`;
  const key = 'startup_meal_status_repair_v1';
  const parse = (row: unknown) => { const r = row as { stale: string; active: string }; JSON.parse(r.stale); JSON.parse(r.active); };
  const variants: Record<string, () => void> = {
    'baseline-3-reads': () => { raw.prepare(stale).all(BASE_NOW); raw.prepare(repair).get(key); raw.prepare(active).all(); },
    'a1824a5-1-read-with-drift': () => parse(raw.prepare(withDrift).get(key, BASE_NOW)),
    'dce4a02-1-short-read': () => parse(raw.prepare(head).get(key, BASE_NOW)),
  };
  const prepared = { s: raw.prepare(stale), r: raw.prepare(repair), a: raw.prepare(active), d: raw.prepare(withDrift), h: raw.prepare(head) };
  variants['baseline-3-reads (reused prepare)'] = () => { prepared.s.all(BASE_NOW); prepared.r.get(key); prepared.a.all(); };
  variants['a1824a5 (reused prepare)'] = () => parse(prepared.d.get(key, BASE_NOW));
  variants['dce4a02 (reused prepare)'] = () => parse(prepared.h.get(key, BASE_NOW));
  const result: Record<string, { p50Us: number; p95Us: number; sqlChars?: number }> = {};
  for (const [name, fn] of Object.entries(variants)) {
    for (let i = 0; i < 300; i += 1) fn();
    const t: number[] = [];
    for (let i = 0; i < 3000; i += 1) { const a = process.hrtime.bigint(); fn(); t.push(Number(process.hrtime.bigint() - a) / 1e3); }
    t.sort((x, y) => x - y);
    result[name] = { p50Us: Number(t[1500]!.toFixed(1)), p95Us: Number(t[2850]!.toFixed(1)) };
  }
  result['a1824a5-1-read-with-drift']!.sqlChars = withDrift.length;
  result['dce4a02-1-short-read']!.sqlChars = head.length;
  console.log(JSON.stringify({ node: process.version, asyncContextDisabled: process.env.QINGSHI_DISABLE_NODE_ASYNC_CONTEXT === '1', result }, null, 2));
} finally {
  raw.close();
  rmSync(dir, { recursive: true, force: true });
}
