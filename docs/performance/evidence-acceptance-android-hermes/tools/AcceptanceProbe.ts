/*
 * Acceptance-only Hermes probe. It is injected into a temporary staging copy and never into the
 * hosted source tree. SQL text is truncated before bindings; network logs contain only method,
 * operation path, status and timing, never headers, credentials, image bytes or response bodies.
 */
import type { SqlExecutor } from '../infrastructure/persistence/sqlDatabase.ts';

type Ev = { s: string; t: number; d: number; r: number; c?: number };
const T0 = Date.now();
const P0 = performance.now();
const at = () => T0 + (performance.now() - P0);
const marks: Record<string, number> = { js_start: T0 };
const sql: Ev[] = [];
let lagMax = 0;
let lagTotal = 0;
let lagTimer: ReturnType<typeof setInterval> | null = null;
let homeMarked = false;
let maintenanceDone = false;
let dumped = false;
let requestSequence = 0;

const sig = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 72);
export function perfMark(name: string): void { if (!(name in marks)) marks[name] = at(); }

export function probeSql(raw: SqlExecutor): SqlExecutor {
  const wrap = <A extends unknown[], R>(fn: (...a: A) => Promise<R>, count: (r: R) => [number, number?]) => async (...a: A): Promise<R> => {
    const t = at();
    const result = await fn(...a);
    if (!dumped) { const [r, c] = count(result); sql.push({ s: sig(String(a[0])), t, d: at() - t, r, ...(c === undefined ? {} : { c }) }); }
    return result;
  };
  return {
    execAsync: wrap(raw.execAsync.bind(raw), () => [0]),
    runAsync: wrap(raw.runAsync.bind(raw), (r) => [0, r.changes]),
    getFirstAsync: wrap(raw.getFirstAsync.bind(raw), (r) => [r ? 1 : 0]) as SqlExecutor['getFirstAsync'],
    getAllAsync: wrap(raw.getAllAsync.bind(raw), (r) => [(r as unknown[]).length]) as SqlExecutor['getAllAsync'],
  };
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(rawUrl);
  if (!url.pathname.startsWith('/v1/ai/')) return originalFetch(input, init);
  const method = String(init?.method ?? (typeof input === 'object' && !(input instanceof URL) ? input.method : 'GET')).toUpperCase();
  const sequence = ++requestSequence;
  const startedAt = at();
  const startedMonotonic = performance.now();
  const base = { sequence, method, path: url.pathname, startedAt };
  try {
    const response = await originalFetch(input, init);
    console.warn('ACCEPT_NET ' + JSON.stringify({ ...base, status: response.status,
      endedAt: at(), durationMs: performance.now() - startedMonotonic }));
    return response;
  } catch (error) {
    console.warn('ACCEPT_NET ' + JSON.stringify({ ...base, status: 0,
      endedAt: at(), durationMs: performance.now() - startedMonotonic,
      error: error instanceof Error ? error.name : 'unknown' }));
    throw error;
  }
};

function dump(): void {
  if (dumped) return;
  dumped = true;
  if (lagTimer) clearInterval(lagTimer);
  const payload = JSON.stringify({ marks, maintenanceDone, lagMax: Math.round(lagMax * 10) / 10, lagTotal: Math.round(lagTotal), sql });
  const id = Math.random().toString(36).slice(2, 8);
  const size = 3000;
  const parts = Math.ceil(payload.length / size);
  for (let i = 0; i < parts; i++) console.warn(`QSJ_PERF ${id} ${i + 1}/${parts} ${payload.slice(i * size, (i + 1) * size)}`);
}

function maybeDump(): void { if (homeMarked) setTimeout(dump, 1500); }

export function perfReady(): void {
  perfMark('ready');
  // Signed-out landing never publishes a dashboard snapshot. Mark the first stable frame after
  // ready and dump there, so empty-data cold start still has a bounded first-screen sample.
  if (!homeMarked) setTimeout(() => {
    if (!homeMarked) { perfMark('home_interactive'); homeMarked = true; maybeDump(); }
  }, 1_500);
  if (lagTimer) return;
  let last = performance.now();
  lagTimer = setInterval(() => {
    const now = performance.now();
    const lag = now - last - 50;
    if (lag > 0) { lagTotal += lag; if (lag > lagMax) lagMax = lag; }
    last = now;
  }, 50);
}

export function perfHomePublished(): void {
  if (homeMarked || 'home_published' in marks) return;
  perfMark('home_published');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    perfMark('home_interactive');
    homeMarked = true;
    maybeDump();
  }));
}

export function perfMaintenanceDone(): void {
  perfMark('maintenance_done');
  maintenanceDone = true;
  maybeDump();
}

export function perfNonHomeReady(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => { perfMark('home_interactive'); homeMarked = true; maybeDump(); }));
}
