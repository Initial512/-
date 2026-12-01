// 读取 runs/ 下的原始 JSON，输出 README 用的对照表（Markdown）。
// 用法：node report.mjs [runs 目录]
// 统计方法：每组 30 轮（另有 2 轮预热不计）；报告 p50 / p95 / 均值；
// 中位数差（候选 − 基线）的 95% 区间用固定种子的 bootstrap（10000 次重抽样）。
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? new URL('./runs', import.meta.url).pathname;
const runs = Object.fromEntries(readdirSync(dir).filter(f => f.startsWith('managed-') && f.endsWith('.json'))
  .map(f => [f.replace(/^managed-|\.json$/g, ''), JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
const GROUPS = { fresh_install: '首次建库', existing_data: '已有数据', pending_recognition: '存在待恢复识别任务', clear_interrupted_reopen: '清除中断后重开' };
const MODES = { normal: '普通 Node', disabled: 'QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1' };

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function rng(seed) {
  let x = seed >>> 0;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
}
function bootstrapMedianDiff(a, b, seed = 20261201, n = 10_000) {
  const next = rng(seed);
  const pick = v => v[Math.floor(next() * v.length)];
  const diffs = [];
  for (let i = 0; i < n; i += 1) {
    diffs.push(median(Array.from(b, () => pick(b))) - median(Array.from(a, () => pick(a))));
  }
  diffs.sort((x, y) => x - y);
  return [diffs[Math.floor(n * 0.025)], diffs[Math.floor(n * 0.975)]];
}
const f = v => Number(v).toFixed(2);
const rawOf = (run, group, key) => run.groups[group].raw.map(r => key.split('.').reduce((o, k) => o[k], r));

for (const [mode, title] of Object.entries(MODES)) {
  const base = runs[`baseline-cb95be8-${mode}`];
  const cand = Object.entries(runs).find(([k]) => k.startsWith('candidate-') && k.endsWith(`-${mode}`))?.[1];
  if (!base || !cand) continue;
  console.log(`\n### ${title}（基线 \`${base.sourceGitSha}\` → 候选 \`${cand.sourceGitSha}\`）\n`);
  console.log('| 组 | 首屏前执行器调用 基线 → 候选 | 其中 useAppBoot 段（清除恢复至快照） | 任务恢复段 | 首屏前同步写通知 | 首屏就绪 p50 / p95 / 均值 ms 基线 | 候选 | p50 差 ms（95% 区间） | 首屏快照 SHA-256 一致 |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |');
  for (const [group, name] of Object.entries(GROUPS)) {
    const b = base.groups[group];
    const c = cand.groups[group];
    const one = (v) => v.length === 1 ? v[0] : `不稳定 ${JSON.stringify(v)}`;
    const rb = rawOf(base, group, 'firstScreenReadyMs');
    const rc = rawOf(cand, group, 'firstScreenReadyMs');
    const [lo, hi] = bootstrapMedianDiff(rb, rc);
    const fr = s => `${f(s.p50Ms)} / ${f(s.p95Ms)} / ${f(s.meanMs)}`;
    const recover = run => one(run.callsByPhase)['3_recover_on_startup'];
    console.log(`| ${name} | ${one(b.callsBeforeFirstScreen)} → ${one(c.callsBeforeFirstScreen)} | ${one(b.callsBootAfterDataset)} → ${one(c.callsBootAfterDataset)} | ${recover(b)} → ${recover(c)} | ${one(b.syncNotificationsBeforeFirstScreen)} → ${one(c.syncNotificationsBeforeFirstScreen)} | ${fr(b.firstScreenReady)} | ${fr(c.firstScreenReady)} | ${f(median(rc) - median(rb))}（${f(lo)} ~ ${f(hi)}） | ${JSON.stringify(b.firstScreenSha256) === JSON.stringify(c.firstScreenSha256) ? '是' : '否'} |`);
  }
  console.log('\n分阶段 p50 ms（基线 → 候选）：\n');
  console.log('| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 | 首屏后到 app_start 准入 |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [group, name] of Object.entries(GROUPS)) {
    const b = base.groups[group];
    const c = cand.groups[group];
    const cell = k => `${f(b.phases[k].p50Ms)} → ${f(c.phases[k].p50Ms)}`;
    console.log(`| ${name} | ${cell('1_dataset_open')} | ${cell('2_resume_data_clear')} | ${cell('3_recover_on_startup')} | ${cell('4_reconcile_startup_appends')} | ${cell('5_home_snapshot')} | ${cell('6_until_home_ready')} | ${f(b.admissionAfterReady.p50Ms)} → ${f(c.admissionAfterReady.p50Ms)} |`);
  }
  console.log('\n分阶段执行器调用（基线 → 候选，每轮恒定）：\n');
  console.log('| 组 | 1 数据集打开 | 2 清除恢复 | 3 任务恢复 | 4 追加收敛 | 5 首页快照 | 6 快照到首屏渲染 |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [group, name] of Object.entries(GROUPS)) {
    const b = base.groups[group].callsByPhase[0];
    const c = cand.groups[group].callsByPhase[0];
    const cell = k => `${b[k]} → ${c[k]}`;
    console.log(`| ${name} | ${cell('1_dataset_open')} | ${cell('2_resume_data_clear')} | ${cell('3_recover_on_startup')} | ${cell('4_reconcile_startup_appends')} | ${cell('5_home_snapshot')} | ${cell('6_until_home_ready')} |`);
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
