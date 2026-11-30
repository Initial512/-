/**
 * 测试专用适配器：用 Node 内置 node:sqlite / fs / crypto 实现与 App 相同的接口，
 * 使仓储、事务、幂等与恢复逻辑在真实 SQLite 引擎上执行。
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { AccountError } from '../../src/application/accounts/api.ts';
import { createVisionGateway } from '../../src/application/accounts/visionGateway.ts';
import type { SecretStorage } from '../../src/infrastructure/secrets/secretStorage.ts';
import type { AppDeps, PreparedImageLike } from '../../src/application/deps.ts';
import { deferredStartupMaintenance, recoverOnStartup } from '../../src/application/keyAndMaintenance.ts';
import { migrate } from '../../src/infrastructure/persistence/migrations.ts';
import {
  createSerializedDatabase,
  type SqlDatabase,
  type SqlExecutor,
  type SqlValue,
} from '../../src/infrastructure/persistence/sqlDatabase.ts';
import { PHOTO_DIR, type FileOps } from '../../src/infrastructure/photos/photoStore.ts';

export function makeTempDir(prefix: string): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    // Windows 上 SQLite WAL 句柄释放可能稍有延迟，重试删除临时目录
    cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }),
  };
}

export interface NodeDb {
  db: SqlDatabase;
  close: () => void;
}

export async function openNodeDb(path: string, options: { migrate?: boolean } = {}): Promise<NodeDb> {
  const raw = new DatabaseSync(path);
  const exec: SqlExecutor = {
    execAsync: async (sql) => {
      raw.exec(sql);
    },
    runAsync: async (sql, params: SqlValue[] = []) => {
      const r = raw.prepare(sql).run(...params);
      return { changes: Number(r.changes) };
    },
    getFirstAsync: async <T>(sql: string, params: SqlValue[] = []) =>
      (raw.prepare(sql).get(...params) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as T[],
  };
  const db = createSerializedDatabase(exec);
  if (options.migrate !== false) await migrate(db);
  return { db, close: () => raw.close() };
}

export function traceSql(db: SqlDatabase, statements: string[]): SqlDatabase {
  const trace = (executor: SqlExecutor): SqlExecutor => ({
    execAsync: async sql => { statements.push(sql); return executor.execAsync(sql); },
    runAsync: async (sql, params) => { statements.push(sql); return executor.runAsync(sql, params); },
    getFirstAsync: async <T>(sql: string, params?: SqlValue[]) => { statements.push(sql); return executor.getFirstAsync<T>(sql, params); },
    getAllAsync: async <T>(sql: string, params?: SqlValue[]) => { statements.push(sql); return executor.getAllAsync<T>(sql, params); },
  });
  return {
    ...trace(db),
    transaction: task => db.transaction(tx => task(trace(tx))),
    readTransaction: task => db.readTransaction(tx => task(trace(tx))),
  };
}

export function nodeFileOps(root: string): FileOps {
  const abs = (rel: string) => {
    if (rel.includes('..')) throw new Error('非法路径');
    return join(root, ...rel.split('/'));
  };
  async function writeVerified(rel: string, data: Uint8Array | string, size: number, sha256: string, revision = false) {
      const bytes = typeof data === 'string' ? Buffer.from(data, 'base64') : data;
      if (!(revision ? /^[a-f0-9]{24}$/ : /^[a-f0-9]{64}$/).test(sha256) || bytes.length !== size
          || createHash('sha256').update(bytes).digest('hex').slice(0, revision ? 24 : 64) !== sha256) {
        throw new Error('文件完整性校验失败');
      }
      const target = abs(rel);
      const temp = target + '.part';
      await mkdir(dirname(target), { recursive: true });
      try {
        await writeFile(temp, bytes);
        await rename(temp, target);
      } finally { await rm(temp, { force: true }); }
  }
  return {
    async listCacheFiles(directory) {
      try {
        return (await readdir(abs(directory), { withFileTypes: true })).filter(entry => entry.isFile())
          .map(entry => directory + '/' + entry.name);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      }
    },
    async readBase64(rel) { return (await readFile(abs(rel))).toString('base64'); },
    writeVerified,
    writeVerifiedAsset: (path, data, size, revision) => writeVerified(path, data, size, revision, true),
    async rebuildThumbnail(path) {
      const thumb = path.replace(/\.jpg$/, '.thumb.jpg');
      if (thumb !== path && !await this.exists(thumb)) await copyFile(abs(path), abs(thumb));
    },
    async copyIn(sourceUri, rel) {
      await mkdir(dirname(abs(rel)), { recursive: true });
      await copyFile(sourceUri, abs(rel));
    },
    async compressPhoto(from, main, thumb) {
      // 测试里不做真实图像处理：两份都复制原文件，只验证路径、清理与引用。
      for (const to of [main, thumb]) {
        try { await stat(abs(to)); throw new Error('目标照片已存在'); } catch (e) { if (e instanceof Error && e.message === '目标照片已存在') throw e; }
      }
      await mkdir(dirname(abs(main)), { recursive: true });
      await copyFile(abs(from), abs(main));
      await copyFile(abs(from), abs(thumb));
    },
    async exists(rel) {
      try {
        await stat(abs(rel));
        return true;
      } catch {
        return false;
      }
    },
    async size(rel) {
      return (await stat(abs(rel))).size;
    },
    async sha256(rel) {
      return createHash('sha256').update(await readFile(abs(rel))).digest('hex');
    },
    async remove(rel) {
      await rm(abs(rel), { force: true });
    },
    async listPhotos() {
      try {
        const entries = await readdir(join(root, PHOTO_DIR), { withFileTypes: true });
        return entries.filter((e) => e.isFile()).map((e) => `${PHOTO_DIR}/${e.name}`);
      } catch {
        return [];
      }
    },
    async listAllPhotos() {
      try {
        const entries = await readdir(join(root, PHOTO_DIR), { recursive: true, withFileTypes: true });
        return entries.filter(e => e.isFile()).map(e => `${PHOTO_DIR}/${join(e.parentPath, e.name).slice(join(root, PHOTO_DIR).length + 1)}`);
      } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
    },
    toUri(rel) {
      return abs(rel);
    },
  };
}

/** 测试专用：等价于 App 启动时「任务恢复 + 首屏后维护」的组合。 */
export async function startupRecovery(deps: AppDeps): Promise<{ recovered: number; orphansRemoved: number; purged: number }> {
  const recovered = await recoverOnStartup(deps);
  const { orphansRemoved, purged } = await deferredStartupMaintenance(deps);
  return { recovered, orphansRemoved, purged };
}

export function memorySecretStorage(): SecretStorage & { dump: () => Map<string, string> } {
  const m = new Map<string, string>();
  return {
    getItemAsync: async (k) => m.get(k) ?? null,
    setItemAsync: async (k, v) => {
      m.set(k, v);
    },
    deleteItemAsync: async (k) => {
      m.delete(k);
    },
    dump: () => m,
  };
}

/** 写一张“照片”到临时位置，模拟相册/相机缓存中的源文件 */
export async function writeFakePhoto(dir: string, name: string, bytes = 2048): Promise<string> {
  const p = join(dir, name);
  const buf = Buffer.alloc(bytes);
  // JPEG SOI 头 + 随机内容，内容本身不会被解码（压缩步骤在测试中被替身替换）
  buf[0] = 0xff;
  buf[1] = 0xd8;
  for (let i = 2; i < bytes; i++) buf[i] = (i * 31) % 251;
  await writeFile(p, buf);
  return p;
}

type FetchLike = (url: string, init: { headers: Record<string, string>; body: string; signal: AbortSignal }) =>
  Promise<{ status: number; text: () => Promise<string> }>;

export interface FakeFetchCall {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export type FakeResponder = (call: FakeFetchCall, signal: AbortSignal) => Promise<{ status: number; body: string }>;

export function fakeFetch(responder: FakeResponder): { fetchImpl: FetchLike; calls: FakeFetchCall[] } {
  const calls: FakeFetchCall[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const call = { url, headers: init.headers, body: JSON.parse(init.body) as unknown };
    calls.push(call);
    const r = await responder(call, init.signal);
    return { status: r.status, text: async () => r.body };
  };
  return { fetchImpl, calls };
}

export function okCompletion(content: string, usage = { prompt_tokens: 812, completion_tokens: 140, total_tokens: 952 }) {
  return {
    status: 200,
    body: JSON.stringify({
      id: 'cmpl-test',
      object: 'chat.completion',
      model: 'deepseek-flash',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage,
    }),
  };
}

export const VALID_RECOGNITION = JSON.stringify({
  food_items: [
    {
      display_name: '米饭',
      visual_evidence: '白色米饭，位于餐盘左侧',
      estimated_portion_g: 150,
      portion_lower_g: 110,
      portion_upper_g: 200,
      preparation: '熟制',
      possible_hidden_ingredients: [],
      needs_user_confirmation: false,
      kcal: 195,
      protein_g: 4,
      fat_g: 0.4,
      carbs_g: 42,
      portion: { group: 'a', region: '主盘', scope: 'meal', kind: 'staple', size: 'medium', basis: '按碗和盛装深度估算' },
    },
  ],
  shared_plate_or_portion_ambiguous: false,
  unreliable_image: false,
  uncertainty_notes: ['缺乏可验证的尺寸参照'],
});

/** 永不返回、直到被 abort 才 reject 的响应（模拟超时/挂起） */
export function hangUntilAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('The operation was aborted')), { once: true });
  });
}

export const TEST_KEY = 'sk-test0000000000000000000000000001';

export interface TestEnv {
  deps: AppDeps<SqlDatabase>;
  nodeDb: NodeDb;
  dbPath: string;
  root: string;
  srcDir: string;
  clock: { t: number };
  online: { v: boolean };
  secrets: ReturnType<typeof memorySecretStorage>;
  calls: FakeFetchCall[];
  setResponder: (r: FakeResponder) => void;
  enableAi: (owner?: string) => void;
  cleanup: () => void;
}

export async function makeEnv(): Promise<TestEnv> {
  const tmp = makeTempDir('m0-');
  const root = join(tmp.dir, 'documents');
  const srcDir = join(tmp.dir, 'picker-cache');
  await mkdir(root, { recursive: true });
  await mkdir(srcDir, { recursive: true });
  const dbPath = join(tmp.dir, 'health_data.sqlite');
  const nodeDb = await openNodeDb(dbPath);
  const clock = { t: Date.UTC(2026, 9, 26, 4, 30) };
  const online = { v: true };
  const secrets = memorySecretStorage();
  let responder: FakeResponder = async () => okCompletion(VALID_RECOGNITION);
  const ff = fakeFetch((c, s) => responder(c, s));
  let seq = 0;
  const deps: AppDeps<SqlDatabase> = {
    db: nodeDb.db,
    files: nodeFileOps(root),
    newId: () => `id-${String(++seq).padStart(8, '0')}`,
    now: () => clock.t,
    tzOffsetMin: () => 480,
    isOnline: async () => online.v,
    prepareImage: async (): Promise<PreparedImageLike> => ({ base64: 'QUJDRA==', sha256: createHash('sha256').update('ABCD').digest('hex'), width: 1280, height: 960 }),
  };
  return {
    deps,
    nodeDb,
    dbPath,
    root,
    srcDir,
    clock,
    online,
    secrets,
    calls: ff.calls,
    enableAi(owner = 'synthetic-account') {
      deps.visionGateway = createVisionGateway(() => owner, async (path, body, method, signal) => {
        if (method !== 'POST') throw new AccountError(410, 'expired_operation');
        const response = await ff.fetchImpl(path, { body: JSON.stringify(body), headers: {}, signal: signal ?? new AbortController().signal });
        if (response.status >= 400) throw new AccountError(response.status, response.status === 503 ? 'dispatch_disabled' : 'request_failed');
        const payload = JSON.parse(await response.text());
        const choice = payload.choices?.[0];
        return { state: 'succeeded', result: { content: choice?.message?.content ?? '', model: payload.model,
          finish_reason: choice?.finish_reason, usage: payload.usage } };
      });
    },
    setResponder: (r) => {
      responder = r;
    },
    cleanup: () => {
      try {
        nodeDb.close();
      } catch {
        // 已关闭
      }
      tmp.cleanup();
    },
  };
}
