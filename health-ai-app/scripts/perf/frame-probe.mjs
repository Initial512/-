#!/usr/bin/env node
/**
 * 真机帧探针：用 adb 驱动真实界面，采集逐帧呈现时间。
 *
 * 数据源：`dumpsys SurfaceFlinger --latency <layer>`——每行是屏幕上真正呈现的一帧
 * （desiredPresentTime / actualPresentTime / frameReadyTime），能算出帧间隔、掉帧与最长停顿。
 * 该机型（Android 15 / 120Hz）不支持 `gfxinfo --framestats` 的 PROFILEDATA 段，故不依赖它；
 * 同时附带 `dumpsys gfxinfo` 的汇总项做归因（UI 线程慢 / 绘制慢 / 位图上传慢）。
 *
 * 用法（需已连接设备并安装 com.aihealth.mvp）：
 *   node scripts/perf/frame-probe.mjs --list
 *   node scripts/perf/frame-probe.mjs tabs --repeat 5
 *   node scripts/perf/frame-probe.mjs expand --repeat 3 --json
 *
 * 只读取帧统计并驱动触摸，不修改应用数据。
 */
import { execFileSync } from 'node:child_process';

const PKG = process.env.PERF_PKG || 'com.aihealth.mvp';
const SERIAL = process.env.ANDROID_SERIAL || '';

const adb = (args) => execFileSync('adb', SERIAL ? ['-s', SERIAL, ...args] : args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const shell = (...args) => adb(['shell', ...args]);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** 底部标签中心（1440×3200 / 560dpi 设备实测）。 */
const TAB = { home: [166, 3025], diet: [443, 3025], recipes: [996, 3025], me: [1273, 3025] };
const tap = ([x, y]) => shell('input', 'tap', String(x), String(y));
const swipe = (x1, y1, x2, y2, ms = 220) => shell('input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(ms));
const key = (code) => shell('input', 'keyevent', code);

/** 当前界面的 text/content-desc 与 bounds：按语义定位按钮，不写死坐标。 */
function uiNodes() {
  shell('uiautomator', 'dump', '/sdcard/perf-ui.xml');
  const xml = shell('cat', '/sdcard/perf-ui.xml');
  const out = [];
  for (const chunk of xml.split('<')) {
    if (!chunk.includes('bounds=')) continue;
    const label = /text="([^"]+)"/.exec(chunk)?.[1] || /content-desc="([^"]+)"/.exec(chunk)?.[1];
    const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(chunk);
    if (!label || !b) continue;
    const [, x1, y1, x2, y2] = b.map(Number);
    if (x2 - x1 < 2 || y2 - y1 < 2) continue;
    out.push({ label, x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), w: x2 - x1, h: y2 - y1 });
  }
  return out;
}
const findNode = (label, nodes = uiNodes()) => nodes.find((n) => n.label === label);
const findNodeWith = (part, nodes = uiNodes()) => nodes.find((n) => n.label.includes(part));

let cachedLayer = null;
/** 应用真正出帧的 surface 图层（进程重启后 id 会变，每次运行重新解析）。 */
function appLayer() {
  if (cachedLayer) return cachedLayer;
  const list = adb(['shell', 'dumpsys', 'SurfaceFlinger', '--list']);
  // 图层名形如 com.aihealth.mvp/com.aihealth.mvp.MainActivity#11009；父图层没有缓冲区，靠下面的非零行筛掉。
  const candidates = [...new Set([...list.matchAll(/[\w.]+\/[\w.]+MainActivity#\d+/g)].map((m) => m[0]))];
  for (const name of candidates) {
    const raw = shell('dumpsys', 'SurfaceFlinger', '--latency', name);
    if (raw.split('\n').slice(1).some((line) => Number(line.split('\t')[1]) > 0)) { cachedLayer = name; return name; }
  }
  throw new Error('找不到应用的 SurfaceFlinger 图层');
}

const HALT = 0x7fffffffffffffffn;
/** 逐帧呈现时间（ns），过滤掉未上屏的占位行。 */
function presented() {
  const layer = appLayer();
  const raw = shell('dumpsys', 'SurfaceFlinger', '--latency', layer);
  const lines = raw.trim().split('\n');
  const periodNs = Number(lines[0]) || 8333333;
  const rows = [];
  for (const line of lines.slice(1)) {
    const [desired, actual, ready] = line.split('\t').map(Number);
    if (!Number.isFinite(actual) || actual <= 0 || actual >= HALT) continue;
    rows.push({ desired, actual, ready });
  }
  rows.sort((a, b) => a.actual - b.actual);
  return { rows, periodNs };
}
const clearLatency = () => shell('dumpsys', 'SurfaceFlinger', '--latency-clear', appLayer());
/** 清空后仍可能留存的旧帧上屏时刻；统计窗口只看这之后的新帧。 */
const baseline = () => { const { rows } = presented(); return rows.length ? rows[rows.length - 1].actual : 0; };

/** gfxinfo 汇总项：用于归因，说明慢在 UI 线程还是绘制/上传。 */
function gfxSummary() {
  const raw = shell('dumpsys', 'gfxinfo', PKG);
  const pick = (re) => Number(new RegExp(re).exec(raw)?.[1] ?? 0);
  return {
    janky: pick('Janky frames: \\d+ \\(([\\d.]+)%\\)'),
    p90: pick('90th percentile: (\\d+)ms'),
    p99: pick('99th percentile: (\\d+)ms'),
    slowUi: pick('Number Slow UI thread: (\\d+)'),
    slowDraw: pick('Number Slow issue draw commands: (\\d+)'),
    slowUpload: pick('Number Slow bitmap uploads: (\\d+)'),
  };
}

const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

/**
 * 把上屏时刻换算成用户能感到的指标：
 * gap = 相邻两帧的间隔；> 1.5 个刷新周期就是一次掉帧，> 3 个周期是明显顿挫。
 */
function summarize({ rows, periodNs }, gfx) {
  const t = rows.map((r) => r.actual);
  const gaps = [];
  for (let i = 1; i < t.length; i++) gaps.push((t[i] - t[i - 1]) / 1e6);
  const refreshMs = periodNs / 1e6;
  const budget = Math.max(16.7, refreshMs * 1.2);
  const dropped = gaps.filter((g) => g > periodNs * 1.5 / 1e6).length;
  const stalls = gaps.filter((g) => g > budget * 2).length;
  const span = t.length > 1 ? (t[t.length - 1] - t[0]) / 1e6 : 0;
  return {
    frames: rows.length,
    spanMs: Math.round(span),
    fps: span > 0 ? r1(((rows.length - 1) / span) * 1000) : null,
    dropped,
    droppedPct: gaps.length ? r1((dropped / gaps.length) * 100) : null,
    stalls,
    p50: r1(quantile(gaps, 0.5)),
    p90: r1(quantile(gaps, 0.9)),
    p99: r1(quantile(gaps, 0.99)),
    maxGap: r1(Math.max(0, ...gaps)),
    gaps: gaps.map((g) => Math.round(g)),
    ...gfx,
  };
}

const goTab = (name) => { tap(TAB[name]); sleep(700); };
const firstCard = (nodes = uiNodes()) => nodes.find((n) => n.h > 300 && n.y > 800 && n.y < 1600 && n.w > 300);
/** 场景里要点的位置：在 setup 里算好（dump 一次要一两秒，放进 act 会把统计窗口撑出假空洞）。 */
let tapHint = { x: 0, y: 0 };

/**
 * 归一化：回到带底部标签栏的顶层页面。上一个场景可能停在详情页 / 面板里，
 * 直接点标签会打空，所以先按返回键直到看见标签栏。
 */
function toTabs() {
  for (let i = 0; i < 4; i++) {
    if (findNode('首页')) return;
    key('KEYCODE_BACK');
    sleep(700);
  }
}

/**
 * 一个场景 = 摆好状态（不计入统计）+ 一个动作（统计窗口内只有这一个动作出的帧）。
 * 只在动作前后取样，场景之间的等待不会被算成一次掉帧。
 */
const SCENARIOS = {
  /** 切到食谱页：200ms 淡入转场。 */
  tabs: { dwell: 600, setup: () => { toTabs(); goTab('home'); }, act: () => tap(TAB.recipes) },
  /** 切到「我的」：同样的淡入转场、但目标页更轻，用来区分「转场本身」和「挂载新页」的成本。 */
  tabme: { dwell: 600, setup: () => { toTabs(); goTab('home'); }, act: () => tap(TAB.me) },
  /** 食谱列表滑动一屏：每帧重画卡片 + 封面图。 */
  scroll: { dwell: 700, setup: () => { toTabs(); goTab('recipes'); swipe(720, 900, 720, 2400, 150); sleep(500); }, act: () => swipe(720, 2400, 720, 900, 180) },
  /** 卡片 → 详情：480ms 展开转场（整页缩放 + 硬件纹理 + 飞行图）。 */
  expand: { dwell: 900, setup: () => { toTabs(); goTab('recipes'); const c = firstCard(); if (!c) throw new Error('找不到第一张食谱卡'); tapHint = c; }, act: () => tap([tapHint.x, tapHint.y]), cleanup: () => { key('KEYCODE_BACK'); sleep(800); } },
  /** 详情 → 返回：collapse 缩回卡片。 */
  collapse: { dwell: 900, setup: () => { toTabs(); goTab('recipes'); const c = firstCard(); if (!c) throw new Error('找不到第一张食谱卡'); tapHint = c; tap([c.x, c.y]); sleep(1100); }, act: () => key('KEYCODE_BACK') },
  /** 我的 → 健康档案：整页横推进入（push，无展开来源）。 */
  push: { dwell: 900, setup: () => { toTabs(); goTab('me'); const n = findNode('查看健康档案与目标'); if (!n) throw new Error('找不到健康档案入口'); tapHint = n; }, act: () => tap([tapHint.x, tapHint.y]) },
  /** 健康档案 → 返回：整页横推退出（pop）。 */
  pop: { dwell: 900, setup: () => { toTabs(); goTab('me'); const n = findNode('查看健康档案与目标'); if (!n) throw new Error('找不到健康档案入口'); tap([n.x, n.y]); sleep(1200); }, act: () => key('KEYCODE_BACK') },
  /** 打开 AI 面板：光球 520ms 展开。 */
  sheet: { dwell: 1000, setup: () => { toTabs(); goTab('recipes'); const f = findNode('AI 推荐食谱'); if (!f) throw new Error('找不到 AI 光球'); tapHint = f; }, act: () => tap([tapHint.x, tapHint.y]), cleanup: () => { const c = findNodeWith('关闭AI'); if (c) tap([c.x, c.y]); sleep(900); } },
  /** 搜索框敲一个字：整表过滤 + 重排。 */
  search: { dwell: 600, setup: () => { toTabs(); goTab('recipes'); const f = findNode('搜索菜名'); if (!f) throw new Error('找不到搜索框'); tap([f.x, f.y]); sleep(500); }, act: () => shell('input', 'text', '鸡'), cleanup: () => { for (let i = 0; i < 2; i++) key('KEYCODE_DEL'); key('KEYCODE_BACK'); sleep(400); } },
  /** 冷启动到可交互；返回 am start -W 的 WaitTime。 */
  coldstart: { cold: true, setup: () => { shell('am', 'force-stop', PKG); cachedLayer = null; sleep(900); },
    act: () => { const out = shell('am', 'start', '-W', '-n', `${PKG}/.MainActivity`); return { coldStartMs: Number(/WaitTime:\s*(\d+)/.exec(out)?.[1] ?? 0) }; } },
};

function run(name, repeat) {
  const sc = SCENARIOS[name];
  if (!sc) throw new Error(`未知场景 ${name}；可选：${Object.keys(SCENARIOS).join(', ')}`);
  const runs = [];
  for (let i = 0; i < repeat; i++) {
    if (sc.cold) { sc.setup(); const extra = sc.act(); sleep(4000); runs.push(extra); shell('dumpsys', 'gfxinfo', PKG, 'reset'); continue; }
    sc.setup();
    shell('dumpsys', 'gfxinfo', PKG, 'reset');
    clearLatency();
    sleep(300);
    const base = baseline();
    sc.act();
    sleep(sc.dwell);
    const sample = presented();
    sample.rows = sample.rows.filter((r) => r.actual > base);
    runs.push(summarize(sample, gfxSummary()));
    sc.cleanup?.();
  }
  return runs;
}

const args = process.argv.slice(2);
const json = args.includes('--json');
const ri = args.indexOf('--repeat');
const repeat = ri >= 0 ? Number(args[ri + 1]) : 3;
const names = args.filter((a, i) => !a.startsWith('--') && i !== ri + 1);

if (args.includes('--list') || !names.length) {
  console.log('场景：' + Object.keys(SCENARIOS).join(', '));
  process.exit(0);
}

const COLS = {
  coldstart: ['coldStartMs'],
  default: ['frames', 'spanMs', 'fps', 'dropped', 'droppedPct', 'stalls', 'p50', 'p90', 'p99', 'maxGap', 'janky', 'p99', 'slowUi', 'slowDraw', 'slowUpload'],
};
for (const name of names) {
  const runs = run(name, repeat);
  if (json) { console.log(JSON.stringify({ scenario: name, runs }, null, 2)); continue; }
  if (args.includes('--trace')) {
    for (const [i, r] of runs.entries()) console.log(`${name}#${i + 1} 帧间隔(ms)：${r.gaps?.join(' ')}`);
    continue;
  }
  const cols = [...new Set(COLS[name] || COLS.default)];
  const med = Object.fromEntries(cols.map((c) => [c, r1(quantile(runs.map((r) => r[c] ?? 0), 0.5))]));
  console.log(`\n## ${name}  (${repeat} 次)  刷新周期 ${(() => { try { return (presented().periodNs / 1e6).toFixed(2); } catch { return '?'; } })()}ms`);
  console.log(cols.join('\t'));
  for (const r of runs) console.log(cols.map((c) => r[c]).join('\t'));
  console.log('中位\t' + cols.map((c) => med[c]).join('\t'));
}
