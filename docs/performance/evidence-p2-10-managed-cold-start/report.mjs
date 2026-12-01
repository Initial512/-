// 读取 runs/ 下的原始 JSON，输出 README 用的对照表（Markdown）。
// 用法：node report.mjs [runs 目录]；不给参数时读取本文件旁的 runs/。
// 统计方法：每组 30 轮实测（另有 2 轮预热不计）。所有耗时统计都从每轮原始值重新计算，只在输出时舍入到 0.01 ms。
// 分位数只有一种算法：最近秩法，升序后取第 ceil(p/100 × n) 个值（与测量脚本的 stats() 相同）。
// 基线 p50、候选 p50、p50 差（候选 p50 − 基线 p50）、bootstrap 每次重抽样的 p50 都用它；
// 95% 区间是 10000 次重抽样差值的 2.5 / 97.5 分位（同一算法），随机数用固定种子。
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2] ?? fileURLToPath(new URL('./runs', import.meta.url));
const runs = Object.fromEntries(readdirSync(dir).filter(f => f.startsWith('managed-') && f.endsWith('.json')).sort()
  .map(f => [f.replace(/^managed-|\.json$/g, ''), JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
const GROUPS = { fresh_install: '首次建库', existing_data: '已有数据', pending_recognition: '存在待恢复识别任务', clear_interrupted_reopen: '清除中断后重开' };
const MODES = { normal: '普通 Node', disabled: 'QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1' };
const PHASES = ['1_dataset_open', '2_resume_data_clear', '3_recover_on_startup', '4_reconcile_startup_appends', '5_home_snapshot', '6_until_home_ready'];
const SEED = 20261201;
const RESAMPLES = 10_000;

function percentile(values, p) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
const p50 = values => percentile(values, 50);
const mean = values => values.reduce((sum, v) => sum + v, 0) / values.length;
function rng(seed) {
  let x = seed >>> 0;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
}
/** 每次重抽样：先抽候选、再抽基线，各自按 p50() 取值后相减。 */
function bootstrapP50Diff(base, cand) {
  const next = rng(SEED);
  const resample = v => Array.from(v, () => v[Math.floor(next() * v.length)]);
  const diffs = [];
  for (let i = 0; i < RESAMPLES; i += 1) {
    const c = p50(resample(cand));
    diffs.push(c - p50(resample(base)));
  }
  return [percentile(diffs, 2.5), percentile(diffs, 97.5)];
}
const f = v => Number(v).toFixed(2);
const raw = (run, group, pick) => run.groups[group].raw.map(pick);
const one = v => v.length === 1 ? v[0] : `不稳定 ${JSON.stringify(v)}`;
const summary = values => `${f(p50(values))} / ${f(percentile(values, 95))} / ${f(mean(values))}`;

for (const [mode, title] of Object.entries(MODES)) {
  const base = runs[`baseline-cb95be8-${mode}`];
  const cand = Object.entries(runs).find(([k]) => k.startsWith('candidate-') && k.endsWith(`-${mode}`))?.[1];
  if (!base || !cand) continue;
  console.log(`\n### ${title}（基线 \`${base.sourceGitSha}\` → 候选 \`${cand.sourceGitSha}\`）\n`);
  console.log('| 组 | 首屏前执行器调用 基线 → 候选 | 其中 useAppBoot 段（清除恢复至快照） | 任务恢复段 | 首屏前同步写通知 | 首屏就绪 p50 / p95 / 均值 ms 基线 | 候选 | p50 差 ms（95% 区间） | 区间含 0 | 首屏快照 SHA-256 一致 |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: |');
  for (const [group, name] of Object.entries(GROUPS)) {
    const b = base.groups[group];
    const c = cand.groups[group];
    const rb = raw(base, group, r => r.firstScreenReadyMs);
    const rc = raw(cand, group, r => r.firstScreenReadyMs);
    const [lo, hi] = bootstrapP50Diff(rb, rc);
    const recover = g => one(g.callsByPhase)['3_recover_on_startup'];
    console.log(`| ${name} | ${one(b.callsBeforeFirstScreen)} → ${one(c.callsBeforeFirstScreen)} | ${one(b.callsBootAfterDataset)} → ${one(c.callsBootAfterDataset)} | ${recover(b)} → ${recover(c)} | ${one(b.syncNotificationsBeforeFirstScreen)} → ${one(c.syncNotificationsBeforeFirstScreen)} | ${summary(rb)} | ${summary(rc)} | ${f(p50(rc) - p50(rb))}（${f(lo)} ~ ${f(hi)}） | ${lo <= 0 && hi >= 0 ? '是' : '否'} | ${JSON.stringify(b.firstScreenSha256) === JSON.stringify(c.firstScreenSha256) ? '是' : '否'} |`);
  }
  console.log('\n分阶段 p50 ms（基线 → 候选）：\n');
  console.log('| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 | 首屏后到 app_start 准入 |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [group, name] of Object.entries(GROUPS)) {
    const cell = pick => `${f(p50(raw(base, group, pick)))} → ${f(p50(raw(cand, group, pick)))}`;
    console.log(`| ${name} | ${PHASES.map(k => cell(r => r.phasesMs[k])).join(' | ')} | ${cell(r => r.admissionAfterReadyMs)} |`);
  }
  console.log('\n分阶段执行器调用（基线 → 候选，每轮恒定）：\n');
  console.log('| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [group, name] of Object.entries(GROUPS)) {
    const b = one(base.groups[group].callsByPhase);
    const c = one(cand.groups[group].callsByPhase);
    console.log(`| ${name} | ${PHASES.map(k => `${b[k]} → ${c[k]}`).join(' | ')} |`);
  }
}

console.log('\n### 正确性核对（每轮均通过，下表取第一轮实测）\n');
console.log('| 运行 | 组 | 阶段顺序 | 首屏快照=库内当日看板 | 首屏餐食 | 准入距首屏 ms | 网关 POST | 网关 GET（operationId） | 识别结果 | 其他账号数据集 | 租约关闭后拒绝 |');
console.log('| --- | --- | :---: | :---: | --- | ---: | ---: | --- | --- | :---: | :---: |');
for (const [key, run] of Object.entries(runs)) {
  for (const [group, name] of Object.entries(GROUPS)) {
    const v = run.groups[group].verification;
    console.log(`| ${key} | ${name} | ${v.orderOk ? '一致' : '不一致'} | ${v.snapshotMatches ? '是' : '否'} | ${v.firstScreenMeals.length ? v.firstScreenMeals.join('、') : '无'} | ${f(v.admissionAfterReadyMs)} | ${v.gatewayPosts} | ${v.gatewayLookups.join('、') || '无'} | ${group === 'pending_recognition' ? `${v.gatewayJob} / ${v.gatewayAttempt} / 食物 ${v.gatewayFoods}` : '—'} | ${run.otherAccountUnchanged ? '未变' : '变化'} | ${v.leaseRejectsAfterClose ? '是' : '否'} |`);
  }
}
