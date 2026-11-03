/**
 * Wave 1 纯函数测试：F-01 状态拆分（W1-01）、返回栈（W1-02）、入口表与内部版开关（W1-05 / W1-14）、时间显示（W1-06）。
 * 测试数据全部是合成的，不含真实用户健康资料。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeMealStatus, summarizeRecognition, suggestsRetake, type MealStatusInput } from '../src/features/meals/mealStatus.ts';
import { createBackRegistry, currentRoute, initialNav, navReducer, resolveBack, type NavState } from '../src/app/navigation/stack.ts';
import { homeConditionRows, homeDockSlots, isInternalBuild, mealMenuItems, meRows, parseInternalFlag, runInternalOnly, WAVE1_FEATURES } from '../src/app/featureFlags.ts';
import { addDays, formatClock, formatDayLabel, monthGrid, parseIsoDate, timeSourceLabel, weekOf } from '../src/domain/time/display.ts';
import { ANDROID_VERSION_CODE, APP_VERSION } from '../src/app/version.ts';
import { buildRecordRows, daySummary, pendingRows } from '../src/features/records/recordsModel.ts';
import type { DashboardMeal } from '../src/domain/dashboard/dashboard.ts';

const food = (name: string, confirm = false) => ({ display_name: name, visual_evidence: '合成测试图', estimated_portion_g: 100,
  portion_lower_g: 80, portion_upper_g: 130, preparation: '熟', possible_hidden_ingredients: [], needs_user_confirmation: confirm });
const result = (unreliable: boolean, items = [food('米饭')]) => JSON.stringify({ food_items: items,
  shared_plate_or_portion_ambiguous: false, unreliable_image: unreliable, uncertainty_notes: [] });
const input = (changes: Partial<MealStatusInput> = {}): MealStatusInput => ({ status: 'completed',
  recognition: summarizeRecognition('completed', result(false)), hasNutrition: false,
  photoAvailable: true, hasKey: true, keyPaused: false, ...changes });
const nav = (...names: NavState['stack']): NavState => ({ stack: names });

test('F-01 不可靠且没有候选：不写「食物已识别」，不计入', () => {
  const v = describeMealStatus(input({ recognition: summarizeRecognition('completed', result(true, [])) }));
  assert.equal(v.kind, 'unreliable');
  assert.equal(v.headline, '无法可靠识别');
  assert.doesNotMatch(v.line + v.headline + v.detail, /食物已识别/);
  assert.equal(v.counted, false);
  assert.equal(suggestsRetake(v), true);
});

test('F-01 不可靠但有候选：仍是「无法可靠识别」，候选不当成识别结果', () => {
  const v = describeMealStatus(input({ recognition: summarizeRecognition('completed', result(true, [food('疑似面条')])) }));
  assert.equal(v.kind, 'unreliable');
  assert.doesNotMatch(v.line, /食物已识别/);
  assert.equal(v.ai, 'AI 已完成');
});

test('旧记录缺少营养快照时提供重新识别入口文案，不写 0', () => {
  const v = describeMealStatus(input());
  assert.equal(v.line, '可重新识别');
  assert.equal(v.headline, '可重新识别');
  assert.doesNotMatch(v.line + v.detail, /\b0\b|kcal/);
  assert.equal(v.counted, false);
});

test('F-01 可靠但没有任何食物：没有识别出食物', () => {
  const v = describeMealStatus(input({ recognition: summarizeRecognition('completed', result(false, [])) }));
  assert.equal(v.kind, 'no_food');
  assert.doesNotMatch(v.line, /食物已识别/);
});

test('F-01 结果解析失败或任务未完成：不是识别依据', () => {
  assert.deepEqual(summarizeRecognition('completed', '{"food_items":"坏的"}'), { quality: 'invalid', candidateCount: 0 });
  assert.deepEqual(summarizeRecognition('completed', 'not json'), { quality: 'invalid', candidateCount: 0 });
  assert.deepEqual(summarizeRecognition('processing', result(false)), { quality: 'none', candidateCount: 0 });
  const v = describeMealStatus(input({ recognition: summarizeRecognition('completed', 'not json') }));
  assert.equal(v.kind, 'invalid');
  assert.doesNotMatch(v.line, /食物已识别/);
});

test('F-01 排队 / 识别中 / 重试 / 失败：照片和 AI 分开写，都暂不计入', () => {
  const none = summarizeRecognition(null, null);
  const cases: [string, string][] = [['queued', '照片已保存 · 等待识别'], ['processing', '照片已保存 · 正在识别'],
    ['retry_wait', '照片已保存 · 等待重试'], ['failed_final', '识别未完成 · 照片已保留']];
  for (const [status, line] of cases) {
    const v = describeMealStatus(input({ status, recognition: none }));
    assert.equal(v.line, line);
    assert.equal(v.photo, '照片已保存');
    assert.equal(v.counted, false);
  }
});

test('F-01 没有 Key / Key 暂停：排队照片写清原因，不写「正在识别」', () => {
  const none = summarizeRecognition(null, null);
  assert.equal(describeMealStatus(input({ status: 'queued', recognition: none, hasKey: false })).line, '照片已保存 · 等待设置 AI Key');
  assert.equal(describeMealStatus(input({ status: 'retry_wait', recognition: none, keyPaused: true })).line, '照片已保存 · 识别已暂停');
  // 识别中的任务不受 Key 状态改写
  assert.equal(describeMealStatus(input({ status: 'processing', recognition: none, hasKey: false })).kind, 'processing');
});

test('识别成功的完整营养快照计入；重识别期间和失败时保留旧快照', () => {
  const full = describeMealStatus(input({ hasNutrition: true }));
  assert.equal(full.headline, null);
  assert.equal(full.counted, true);
  const running = describeMealStatus(input({ hasNutrition: true, jobState: 'processing' }));
  assert.equal(running.line, '正在重新识别');
  assert.equal(running.counted, true);
  const failed = describeMealStatus(input({ hasNutrition: true, jobState: 'failed_final' }));
  assert.match(failed.line, /已保留原估算/);
  assert.equal(failed.counted, true);
});

test('F-01 needs_confirmation 不计入，也不能被别的状态绕过', () => {
  const v = describeMealStatus(input({ status: 'needs_confirmation', hasNutrition: true }));
  assert.equal(v.line, '可重新识别');
  assert.equal(v.counted, false);
});

test('F-01 照片文件丢了：照片状态单独写「照片不可用」，AI 状态照写', () => {
  const v = describeMealStatus(input({ photoAvailable: false }));
  assert.equal(v.photo, '照片不可用');
  assert.equal(v.ai, 'AI 已完成');
  assert.equal(suggestsRetake(v), true);
});

test('返回栈：返回顺序是拦截器 → 上一页 → 退出', () => {
  const root = initialNav();
  assert.equal(resolveBack(root, false), 'exit');
  const deep = navReducer(navReducer(root, { type: 'push', route: { name: 'records', date: null } }), { type: 'push', route: { name: 'meal', mealId: 'm1' } });
  assert.equal(resolveBack(deep, true), 'handled');
  assert.equal(resolveBack(deep, false), 'pop');
  const back1 = navReducer(deep, { type: 'pop' });
  assert.deepEqual(currentRoute(back1), { name: 'records', date: null });
  assert.equal(navReducer(navReducer(back1, { type: 'pop' }), { type: 'pop' }).stack.length, 1, '根页不会被弹掉');
});

test('返回栈：拍照保存后栈是「首页 › 详情」，相机和预览不留', () => {
  const s = navReducer(nav({ name: 'home' }, { name: 'me' }), { type: 'openSavedMeal', mealId: 'm9', from: 'camera' });
  assert.deepEqual(s.stack, [{ name: 'home' }, { name: 'meal', mealId: 'm9' }]);
  const r = navReducer(nav({ name: 'home' }, { name: 'records', date: '2026-10-28' }), { type: 'openSavedMeal', mealId: 'm8', from: 'records' });
  assert.deepEqual(r.stack.map((x) => x.name), ['home', 'records', 'meal']);
});

test('返回栈：删除一餐后回到打开详情的那一页；连点同一入口只进一次', () => {
  const s = nav({ name: 'home' }, { name: 'records', date: null }, { name: 'meal', mealId: 'm1' });
  assert.deepEqual(navReducer(s, { type: 'closeMeal', mealId: 'm1' }).stack.map((x) => x.name), ['home', 'records']);
  assert.deepEqual(navReducer(nav({ name: 'meal', mealId: 'm1' }), { type: 'closeMeal', mealId: 'm1' }).stack, [{ name: 'home' }]);
  const twice = navReducer(navReducer(initialNav(), { type: 'push', route: { name: 'me' } }), { type: 'push', route: { name: 'me' } });
  assert.equal(twice.stack.length, 2);
});

test('返回拦截器后进先出；注销后不再拦截', () => {
  const reg = createBackRegistry();
  const calls: string[] = [];
  const offA = reg.register(() => { calls.push('a'); return true; });
  const offB = reg.register(() => { calls.push('b'); return false; });
  assert.equal(reg.dispatch(), true);
  assert.deepEqual(calls, ['b', 'a']);
  offA(); offB();
  assert.equal(reg.dispatch(), false);
  assert.equal(reg.size(), 0);
});

test('内部版开关：只认字符串 "true"', () => {
  assert.equal(parseInternalFlag('true'), true);
  for (const v of ['TRUE', 'True', '1', 'yes', ' true', 'true ', '', 'false', true, 1, undefined, null]) assert.equal(parseInternalFlag(v), false, String(v));
  assert.equal(isInternalBuild(), parseInternalFlag(process.env.EXPO_PUBLIC_INTERNAL_BUILD));
});

test('内部版执行层保护：正式版不执行危险调试操作', () => {
  let ran = 0; let blocked = 0;
  assert.equal(runInternalOnly(false, () => { ran++; return 'x'; }, () => { blocked++; }), undefined);
  assert.equal(runInternalOnly(true, () => { ran++; return 'x'; }), 'x');
  assert.deepEqual([ran, blocked], [1, 1]);
});

test('eas.json：development 打开内部版，preview 关闭，其他配置不能打开', () => {
  const eas = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'eas.json'), 'utf8')) as { build: Record<string, { env?: Record<string, string> }> };
  assert.equal(eas.build.development?.env?.EXPO_PUBLIC_INTERNAL_BUILD, 'true');
  assert.equal(eas.build.preview?.env?.EXPO_PUBLIC_INTERNAL_BUILD, 'false');
  for (const [name, profile] of Object.entries(eas.build)) if (name !== 'development') assert.notEqual(profile.env?.EXPO_PUBLIC_INTERNAL_BUILD, 'true', name);
});

test('K4 入口表：第一波没做好的功能一律不出现', () => {
  assert.deepEqual(homeDockSlots(WAVE1_FEATURES), ['records', 'camera', 'me'], 'CR-HOME-NAV-01 三个入口');
  assert.deepEqual(homeDockSlots({ ...WAVE1_FEATURES, weightTrends: true }), ['records', 'camera', 'me']);
  assert.deepEqual(meRows(WAVE1_FEATURES, false), ['aiKey', 'health', 'privacy']);
  assert.deepEqual(meRows(WAVE1_FEATURES, true), ['aiKey', 'health', 'privacy', 'internal']);
  assert.deepEqual(mealMenuItems(WAVE1_FEATURES, true), ['delete']);
  assert.deepEqual(mealMenuItems(WAVE1_FEATURES, false), ['delete']);
  assert.deepEqual(homeConditionRows(WAVE1_FEATURES, { hasKey: true, keyPaused: false, todayReportReady: true }), [], '日报没做好不出现日报行');
  assert.deepEqual(homeConditionRows(WAVE1_FEATURES, { hasKey: false, keyPaused: false, todayReportReady: false }), ['aiSetup']);
  for (const v of Object.values(WAVE1_FEATURES)) assert.equal(v, false);
});

test('时间显示：按记录自己的时区，统计日日期运算', () => {
  const utc = Date.UTC(2026, 9, 28, 4, 31); // 东八区 12:31
  assert.equal(formatClock(utc, 480), '12:31');
  assert.equal(formatDayLabel('2026-10-28'), '10月28日 周三');
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.deepEqual(weekOf('2026-10-28'), ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
  const grid = monthGrid(2026, 10);
  assert.equal(grid.filter(Boolean).length, 31);
  assert.equal(grid.indexOf('2026-10-01'), 3, '2026-10-01 是周四');
  assert.throws(() => parseIsoDate('2026-02-30'));
  assert.deepEqual(timeSourceLabel('library'), { label: '可能是导入时间', warn: true });
  assert.deepEqual(timeSourceLabel('camera'), { label: '拍照时间', warn: false });
  assert.equal(timeSourceLabel(null).label, '记录时间');
});

test('版本号：package.json 为唯一来源，Expo 动态配置和 App 展示一致', () => {
  const root = join(import.meta.dirname, '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; androidVersionCode: number };
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { version: string; packages: { '': { version: string } } };
  const appJson = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')) as { expo: Record<string, unknown> };
  const configure = createRequire(import.meta.url)(join(root, 'app.config.cjs')) as (input: { config: Record<string, unknown> }) => {
    version: string; android: { versionCode: number };
  };
  const resolved = configure({ config: appJson.expo });
  assert.equal(pkg.version, '0.2.2');
  assert.equal(pkg.androidVersionCode, 7);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(APP_VERSION, pkg.version);
  assert.equal(ANDROID_VERSION_CODE, pkg.androidVersionCode);
  assert.equal(resolved.version, pkg.version);
  assert.equal(resolved.android.versionCode, pkg.androidVersionCode);
  assert.equal('version' in appJson.expo, false);
  assert.equal('versionCode' in (appJson.expo.android as Record<string, unknown>), false);
});


const meal = (id: string, minute: number, changes: Partial<DashboardMeal> = {}): DashboardMeal => ({ id, capturedAt: Date.UTC(2026, 9, 28, 0, minute),
  tzOffset: 480, mealType: null, status: 'completed', names: [], photoPath: 'photos/x.jpg', nutrition: null, incomplete: true,
  recognition: { quality: 'reliable', candidateCount: 1 }, photoAvailable: true, captureSource: 'camera', jobState: 'completed', ...changes });

test('R1 记录行：按时间排，相册照片标「可能是导入时间」，待处理只列没计入的', () => {
  const rows = buildRecordRows([meal('b', 90, { status: 'processing', recognition: undefined }), meal('a', 10, { captureSource: 'library' })], { hasKey: true, keyPaused: false });
  assert.deepEqual(rows.map((r) => r.id), ['a', 'b']);
  assert.equal(rows[0]!.time, '08:10');
  assert.deepEqual(rows[0]!.timeSource, { label: '可能是导入时间', warn: true });
  assert.equal(rows[0]!.status.line, '可重新识别');
  assert.equal(rows[1]!.status.line, '照片已保存 · 正在识别');
  assert.equal(pendingRows(rows).length, 2, '没有营养快照的都还没计入');
  const counted = buildRecordRows([meal('c', 5, { nutrition: { kcal: 500, low: 400, high: 600, protein: 20, fat: 15, carbs: 60 }, incomplete: false })], { hasKey: true, keyPaused: false });
  assert.equal(pendingRows(counted).length, 0);
});

test('R1 一天的小结：旧记录提示可重新识别，不编造热量或部分合计', () => {
  const base = { statisticsDate: '2026-10-28', target: null, remaining: null };
  assert.equal(daySummary(null), '没有记录');
  assert.equal(daySummary({ ...base, meals: [], total: { kcal: 0, low: 0, high: 0, protein: 0, fat: 0, carbs: 0 }, incompleteCount: 0 }), '没有记录');
  assert.equal(daySummary({ ...base, meals: [meal('a', 1)], total: null, incompleteCount: 1 }), '1 条 · 可重新识别');
  const total = { kcal: 512.4, low: 400, high: 600, protein: 1, fat: 1, carbs: 1 };
  assert.equal(daySummary({ ...base, meals: [meal('a', 1), meal('b', 2)], total, incompleteCount: 1 }), '2 条 · 可重新识别 · 约 512 kcal');
  assert.doesNotMatch(daySummary({ ...base, meals: [meal('a', 1)], total: null, incompleteCount: 1 }), /\b0\b/);
});
