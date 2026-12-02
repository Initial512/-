import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recognizeLatestPhoto as runPendingJobs } from './helpers/explicitRecognition.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { loadLocalSnapshot } from '../src/application/homeSnapshot.ts';
import { createRecordsDataSource } from '../src/application/recordsData.ts';
import { estimateRecognizedMeal } from '../src/domain/recognition/portionValidation.ts';
import type { PortionEvidence } from '../src/domain/recognition/portionEvidence.ts';
import { parseFoodRecognition } from '../src/infrastructure/deepseek/foodRecognition.ts';
import { canDiscardForRetake, findMealRecord, queueMealCorrection, setFoodIntake } from '../src/infrastructure/persistence/mealRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { PORTION_EXAMPLE_CASES } from '../src/infrastructure/deepseek/portionExamples.ts';
import { buildRecordRows } from '../src/features/records/recordsModel.ts';
import { mealCalories } from '../src/features/records/dietPresentation.ts';
import { describeMealStatus, suggestsRetake } from '../src/features/meals/mealStatus.ts';
import { createMealDetailReader } from '../src/application/mealDetail.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { makeEnv, okCompletion, openNodeDb, writeFakePhoto } from './helpers/nodeAdapters.ts';

const meal = (food_items: unknown[]) => ({
  food_items, shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: [],
});

function drink(name: string, grams: number, basis: string, kcal: number, carbs: number, protein = 0, fat = 0) {
  const portion = evidence({ group: name, region: `${name}容器`, kind: 'other', basis });
  return { ...candidate(name, grams, kcal, portion, ''), visual_evidence: basis,
    carbs_g: carbs, protein_g: protein, fat_g: fat };
}

test('F-14 饮料 Fixture 按参考份量估算，区分无糖与含糖，保留标签依据及粗估区间', () => {
  const full = drink('雪碧（含糖）', 888, '包装容量：888 ml，按汽水类别粗估', 355.2, 88.8);
  const half = drink('雪碧（含糖）', 444, '参考容量：约444 ml，按汽水类别粗估', 177.6, 44.4);
  assert.equal(estimate(full).food_items[0]?.kcal, 2 * estimate(half).food_items[0]!.kcal!);
  const drinks = [
    drink('无糖雪碧（零热量）', 444, '半瓶，包装可见零热量标识', 0, 0),
    drink('可乐', 300, '透明杯约 300 ml，采用含糖可乐类别参考', 126, 31.5),
    drink('橙汁', 200, '按参考容量：200 ml；标签每 100 ml 为 52 kcal、13 g 碳水', 104, 26),
    drink('牛奶', 206, '参考容量：200 ml；按约 1.03 g/ml 换算；标签每 100 ml 为 60 kcal', 120, 10, 6, 6),
    drink('含糖红茶', 250, '参考容量：约250 ml；按杯型粗估', 75, 18.75),
    drink('咖啡乳饮料', 200, '瓶身标签为每份 100 ml，估计约两份', 110, 14, 4, 4),
    drink('矿泉水', 300, '按瓶形粗估约 300 ml', 0, 0),
  ];
  const estimated = estimate(...drinks);
  assert.deepEqual(estimated.food_items.map(f => f.kcal), [0, 126, 104, 120, 75, 110, 0]);
  assert.deepEqual(estimated.food_items.map(f => f.carbs_g), [0, 31.5, 26, 10, 18.75, 14, 0]);
  assert.equal(estimated.excluded_items, undefined);
  assert.equal(estimated.food_items[3]?.estimated_portion_g, 206);
  assert.equal(estimated.food_items[4]?.portion_lower_g, 200);
  assert.equal(estimated.food_items[4]?.portion_upper_g, 300);
  for (const name of ['普通可乐', '无糖牛奶', '10卡果味饮料']) {
    assert.equal(estimate(drink(name, 200, '杯内约 200 ml', 0, 0)).food_items.length, 0);
  }
});

test('FIX3 F-14 采用包装参考容量并校验标签口径与零热量', () => {
  const bottle = drink('含糖汽水', 888, '包装容量：888 ml；类别粗估', 355.2, 88.8);
  bottle.visual_evidence = '液面在瓶身中部，已经饮用一部分';
  assert.equal(estimate(bottle).food_items[0]?.kcal, 355.2);
  assert.equal(estimate(drink('含糖汽水', 450, bottle.portion.basis, 180, 45)).food_items.length, 0);
  for (const label of ['每100ml：52 kcal、碳水13 g', '每份100 ml：52 kcal、碳水13 g', '整瓶：104 kcal、碳水26 g']) {
    const basis = `包装容量：200 ml；标签${label}`;
    assert.equal(estimate(drink('橙汁', 200, basis, 104, 26)).food_items[0]?.kcal, 104);
    assert.equal(estimate(drink('橙汁', 200, basis + '；标签换算热量：52 kcal', 52, 13)).food_items.length, 0);
    assert.equal(estimate(drink('橙汁', 200, basis, 104, 13)).food_items.length, 0);
  }
  const uncertain = estimate(drink('果味饮料', 230, '参考容量：约230 ml；按杯型与类别粗估，无标签', 92, 23));
  assert.equal(uncertain.food_items[0]?.kcal, 92);
  assert.match(uncertain.uncertainty_notes.join(' '), /参考容量为粗估/);

  const label = estimate(drink('无糖茶饮', 450, '参考容量：450 ml；可读标签标示整份20 kcal、碳水20 g', 20, 20));
  assert.equal(label.food_items[0]?.kcal, 20);
  assert.match(label.uncertainty_notes.join(' '), /保留标签热量/);
  const labelMismatch = estimate(drink('果汁', 200, '参考容量：200 ml；营养来源：可读标签；标签换算热量：40 kcal', 80, 20));
  assert.match(labelMismatch.excluded_items?.[0]?.exclusion_reason ?? '', /标签.*冲突/);
  const impossible = estimate(drink('咖啡乳饮料', 200, '参考容量：200 ml；按可读标签，整瓶5 kcal、蛋白质10 g、脂肪20 g', 5, 0, 10, 20));
  assert.match(impossible.excluded_items?.[0]?.exclusion_reason ?? '', /标签.*冲突/);
  assert.equal(estimate(drink('无糖茶饮', 450, '参考容量：450 ml；无标签，类别粗估', 20, 20)).food_items[0]?.kcal, 80);

  for (const name of ['示例牌饮用天然矿泉水（550ml）', '百岁山天然矿泉水550ml', '示例牌纯净水500ml', '矿泉水', '瓶装水', '白水']) {
    assert.equal(estimate(drink(name, 200, '参考容量：约200 ml；按白水参考', 0, 0)).food_items[0]?.kcal, 0);
  }
  assert.equal(estimate(drink('原味气泡水', 200, '参考容量：200 ml；配料：水、二氧化碳', 0, 0)).food_items[0]?.kcal, 0);
  assert.equal(estimate(drink('无糖汽水', 200, '参考容量：200 ml；包装可见0 kcal标识', 0, 0)).food_items[0]?.kcal, 0);
  assert.equal(estimate(drink('无糖奶茶（非零热量）', 200, '参考容量：200 ml；乳饮料类别粗估', 36, 0, 0, 4)).food_items[0]?.kcal, 36);
  for (const name of ['含糖汽水', '低糖汽水', '含糖汽水（非零热量）', '无糖汽水（不是零热量）', '零热量代糖蛋糕', '零热量咖啡蛋糕']) {
    assert.equal(estimate(drink(name, 200, '包装标签有零热量标识', 0, 0)).food_items.length, 0, name);
  }
  assert.equal(estimate(drink('无糖汽水（零热量）', 200, '杯内约200 ml，标签看不清', 0, 0)).food_items.length, 0);
});

test('F-14 托管识别返回的瓶装雪碧和零热量水分别进入 SQLite、首页及饮食页', async () => {
  const env = await makeEnv();
  try {
    env.enableAi();
    const fixtures = PORTION_EXAMPLE_CASES.slice(-2);
    for (const [index, fixture] of fixtures.entries()) {
      env.setResponder(async () => okCompletion(fixture));
      const photo = await writeFakePhoto(env.srcDir, `beverage-${index}.jpg`);
      await submitPhoto(env.deps, { clientOpId: `beverage-${index}`, sourceUri: photo,
        captureSource: 'camera', width: 320, height: 240, capturedAtUtc: null });
      assert.equal((await runPendingJobs(env.deps)).completed, 1);
    }
    assert.equal(env.calls.length, 2, '每张照片仅发送一次 mock 请求');
    for (const call of env.calls) {
      assert.equal(call.url, '/v1/ai/recognitions');
      assert.doesNotMatch(JSON.stringify(call.body), /messages|response_format/);
    }
    const rows = await env.deps.db.getAllAsync<{ display_name: string; kcal_est: number; carbs_g: number }>(
      'SELECT display_name, kcal_est, carbs_g FROM food_items ORDER BY kcal_est DESC');
    assert.deepEqual(rows.map(row => ({ ...row })), [
      { display_name: '雪碧（含糖）', kcal_est: 355.2, carbs_g: 88.8 },
      { display_name: '矿泉水', kcal_est: 0, carbs_g: 0 },
    ]);
    const home = (await loadLocalSnapshot(env.deps, false)).value.dashboard;
    assert.equal(home.status, 'fulfilled');
    assert.equal(home.value.total?.kcal, 355.2);
    assert.equal(home.value.incompleteCount, 0);
    const records = await createRecordsDataSource(env.deps).loadDashboard(home.value.statisticsDate);
    assert.deepEqual(records.total, home.value.total);
    assert.equal(records.meals.find(m => m.names.includes('矿泉水'))?.nutrition?.kcal, 0);
    assert.equal(mealCalories(records.meals).reduce((sum, period) => sum + (period.kcal ?? 0), 0), 355.2);
    assert.ok(buildRecordRows(records.meals, { hasKey: true, keyPaused: false })
      .every(row => row.status.kind === 'estimated' && row.status.counted));
    const soda = await env.deps.db.getFirstAsync<{ id: string; meal_id: string }>(
      "SELECT id, meal_id FROM food_items WHERE display_name = '雪碧（含糖）'");
    assert.ok(soda);
    await setFoodIntake(env.deps.db, soda.meal_id, soda.id, 0.5, env.clock.t);
    const edited = await createRecordsDataSource(env.deps).loadDashboard(home.value.statisticsDate);
    assert.equal(edited.total?.kcal, 177.6);
    assert.equal(edited.total?.carbs, 44.4);
    assert.equal(env.calls.length, 2, '调整摄入比例在本机完成');
    assert.equal((await env.deps.db.getFirstAsync<{ version: number }>(
      'SELECT MAX(version) AS version FROM schema_migrations'))?.version, 22);
  } finally {
    env.cleanup();
  }
});

function evidence(overrides: Partial<PortionEvidence> = {}): PortionEvidence {
  return { group: 'plate-a', region: '近处主盘', scope: 'meal', kind: 'dumpling', size: 'medium',
    basis: '按近处餐叉和盘中可见轮廓估算', ...overrides };
}

function candidate(name: string, grams: number, kcal: number, portion: PortionEvidence, preparation = '水煮') {
  return { display_name: name, visual_evidence: '近处餐叉旁可见数个褶皱轮廓', preparation,
    estimated_portion_g: grams, portion_lower_g: grams * 0.8, portion_upper_g: grams * 1.2,
    kcal, protein_g: kcal / 20, fat_g: kcal / 30, carbs_g: kcal / 8,
    possible_hidden_ingredients: [], needs_user_confirmation: false, portion };
}

function estimate(...foods: unknown[]) {
  const parsed = parseFoodRecognition(JSON.stringify(meal(foods)));
  if (!parsed.ok) assert.fail(parsed.reason);
  return estimateRecognizedMeal(parsed.value);
}

async function recognize(foods: unknown[], raw?: string, failWrite = false, expectedCompleted = raw || failWrite ? 0 : 1) {
  const env = await makeEnv();
  try {
    env.enableAi();
    env.setResponder(async () => okCompletion(raw ?? JSON.stringify(meal(foods))));
    const photo = await writeFakePhoto(env.srcDir, 'synthetic.jpg');
    const { mealId } = await submitPhoto(env.deps, { clientOpId: 'portion-fixture', sourceUri: photo,
      captureSource: 'camera', width: 320, height: 240, capturedAtUtc: null });
    if (failWrite) await env.deps.db.runAsync(`CREATE TRIGGER reject_food_insert BEFORE INSERT ON food_items
      BEGIN SELECT RAISE(ABORT, 'fixture disk error'); END`);
    assert.equal((await runPendingJobs(env.deps)).completed, expectedCompleted);
    assert.equal(env.calls.length, 1);
    const record = (await findMealRecord(env.deps.db, mealId))!;
    const dashboard = await loadDashboard(env.deps.db, env.clock.t, 480);
    const rows = await env.deps.db.getAllAsync<{ id: string; source_kind: string; source_ref: string; display_name: string }>(
      "SELECT id, source_kind, source_ref, display_name FROM food_items WHERE status = 'active' ORDER BY candidate_index");
    const reopened = await createMealDetailReader({ db: env.deps.db, now: env.deps.now,
      tzOffsetMin: () => 480, verifiedKeyInstance: async () => env.deps.visionGateway?.identity() ?? null }).read(mealId);
    const entry = dashboard.meals[0]!;
    const status = describeMealStatus({ status: entry.status, recognition: entry.recognition!, hasNutrition: !!entry.nutrition,
      photoAvailable: true, hasKey: true, keyPaused: false, jobState: entry.jobState });
    return { record, dashboard, rows, reopened, status, discardable: await canDiscardForRetake(env.deps.db, mealId) };
  } finally {
    env.cleanup();
  }
}

test('FOOD-1 用户 A 形态回归：合成响应通过任务、SQLite、详情快照和日汇总只计一次', async () => {
  // Reported observations: approximately 15 dumplings, mixed colors, sauce and background candidates, about 1390 kcal.
  // The row-level numbers, overlapping coverage and unit-weight evidence below are invented for this replay.
  const portions = [
    candidate('白绿水饺', 600, 960, evidence({ count: [14, 16], unit_g: [20, 24] })),
    candidate('绿色水饺', 175, 300, evidence({ count: [5, 6], unit_g: [20, 24] })),
    candidate('蘸料', 30, 35, evidence({ group: 'sauce', kind: 'sauce', scope: 'uncertain' })),
    candidate('背景盘水饺', 80, 95, evidence({ group: 'background', region: '后桌', scope: 'background' })),
  ];
  const oldShape = portions.map(({ portion: _portion, ...food }) => food);
  // F-07：新任务的新协议响应必须带 portion；旧格式只允许历史读取，不能再进入新任务营养统计。
  const rejected = await recognize(oldShape, undefined, false, 0);
  assert.equal(rejected.rows.length, 0);
  assert.equal(rejected.dashboard.total, null);

  const updated = await recognize(portions);
  const snapshot = JSON.parse(updated.record.result_json!);
  assert.equal(updated.rows.length, 1);
  assert.equal(updated.rows[0]?.source_kind, 'ai_fallback');
  assert.equal(snapshot.food_items[0].estimated_portion_g, 330);
  assert.equal(snapshot.food_items[0].portion_lower_g, 280);
  assert.equal(snapshot.food_items[0].portion_upper_g, 384);
  assert.equal(snapshot.excluded_items.length, 3);
  assert.equal(snapshot.portion_warning, true);
  assert.deepEqual(JSON.parse(updated.record.snapshot_foods_json!), [
    { id: updated.rows[0]?.id, intake_ratio: 1, whole_dish: 0, display_name: '白绿水饺', estimated_portion_g: 330, visible_count: [14, 16], kcal: 528 },
  ]);
  assert.equal(updated.dashboard.meals[0]?.nutrition?.kcal, 528);
  assert.equal(updated.dashboard.total?.kcal, 528);
  assert.ok(Math.abs(updated.dashboard.total!.protein - 26.4) < 1e-8);
  assert.ok(Math.abs(updated.dashboard.total!.fat - 17.6) < 1e-8);
  assert.ok(Math.abs(updated.dashboard.total!.carbs - 66) < 1e-8);
});

test('同组子项在前时仍使用完整餐盘，另一个区域的同名食物独立计入', () => {
  const result = estimate(
    candidate('绿色水饺', 105, 180, evidence({ count: [5, 6] })),
    candidate('水饺', 320, 600, evidence({ count: [13, 16] })),
    candidate('水饺', 125, 225, evidence({ group: 'second', region: '近处小碟', count: [5, 6] })),
  );
  assert.deepEqual(result.food_items.map(f => f.estimated_portion_g), [320, 125]);
  assert.equal(result.excluded_items?.[0]?.portion.scope, 'duplicate');
});

test('不同组但精确指向同一区域与视觉线索时去重', () => {
  const result = estimate(candidate('水饺', 180, 300, evidence({ count: [8, 9] })),
    candidate('白色饺子', 180, 300, evidence({ count: [8, 9], group: 'extra' })));
  assert.equal(result.food_items.length, 1);
});

test('B 组提示词样例的同盘异组水饺只计 480 kcal，不同区域各计一份', () => {
  const bundle = JSON.parse(readFileSync(new URL('../../backend/prompts/bundle.json', import.meta.url), 'utf8')) as { food_system: string };
  const example = JSON.parse(bundle.food_system.split('\n').at(-1)!);
  const [dumplings] = example.food_items;
  const extra = { ...dumplings, portion: { ...dumplings.portion, group: 'extra' } };
  const estimateWith = (duplicate: typeof extra) => {
    const parsed = parseFoodRecognition(JSON.stringify({ ...example, food_items: [dumplings, duplicate] }),
      { requirePortion: true });
    assert.ok(parsed.ok);
    return estimateRecognizedMeal(parsed.value);
  };

  const separate = estimateWith({ ...extra, portion: { ...extra.portion, region: '另一餐盘' } });
  assert.deepEqual(separate.food_items.map(item => item.kcal), [480, 480]);

  const samePlate = estimateWith(extra);
  assert.deepEqual({
    servings: samePlate.food_items.length,
    kcal: samePlate.food_items.reduce((sum, item) => sum + (item.kcal ?? 0), 0),
  }, { servings: 1, kcal: 480 });
  assert.equal(samePlate.excluded_items?.find(item => item.portion.group === 'extra')?.portion.scope, 'duplicate');
  assert.ok(dumplings.visual_evidence.trim().length >= 8);
  assert.ok(example.excluded_items[0].visual_evidence.trim().length >= 8);
});

test('单件重量支持大型煎饺 600 g 时保留，异常偏低和单件单位冲突时重估', () => {
  const result = estimate(
    candidate('煎饺', 600, 1100, evidence({ size: 'large', count: [13, 15], unit_g: [38, 45] }), '煎'),
    candidate('水饺', 45, 80, evidence({ region: '小碟', group: 'second', count: [10, 12], unit_g: [20, 24] })),
    candidate('水饺', 860, 1400, evidence({ region: '白碟', group: 'third', count: [9, 11], unit_g: [90, 95] })),
  );
  assert.deepEqual(result.food_items.map(f => f.estimated_portion_g), [600, 242, 235]);
  assert.deepEqual(result.food_items.map(f => f.preparation), ['煎', '水煮', '水煮']);
});

test('白饭和全熟蛋按可食克重用本地参考，清炒菜保留 AI 来源', async () => {
  const rice = candidate('白米饭', 180, 350, evidence({ kind: 'staple' }), '蒸');
  const egg = candidate('水煮鸡蛋', 49, 120, evidence({ group: 'egg', region: '左格', kind: 'egg', count: [1, 1] }));
  const greens = candidate('清炒芥兰', 110, 90, evidence({ group: 'greens', region: '右格', kind: 'mixed' }), '炒');
  const { rows, dashboard } = await recognize([rice, egg, greens]);
  assert.deepEqual(rows.map(f => f.source_kind), ['database', 'database', 'ai_fallback']);
  assert.deepEqual(rows.slice(0, 2).map(f => f.source_ref), ['usda-fdc:169757', 'usda-fdc:173424']);
  assert.ok(Math.abs(dashboard.total!.kcal - (234 + 75.95 + 90)) < 1e-8);
});

test('共享拼桌、遮挡盖饭和用量不明的蘸料允许只返回识别证据', () => {
  const result = estimate(
    { display_name: '盖饭', portion: evidence({ kind: 'mixed', scope: 'uncertain', size: 'unknown' }) },
    { display_name: '桌中鲈鱼', portion: evidence({ kind: 'mixed', scope: 'shared' }) },
    { display_name: '辣油', portion: evidence({ kind: 'sauce', scope: 'uncertain' }) },
    { display_name: '远处甜品', portion: evidence({ kind: 'other', scope: 'background' }) },
  );
  assert.equal(result.food_items.length, 0);
  assert.equal(result.excluded_items?.length, 4);
  assert.equal(result.portion_warning, true);
});

test('没有可信重量或营养依据时保留排除记录，有依据的少量蘸料保留区间', () => {
  const result = estimate(
    candidate('寿司', 960, 1200, evidence({ kind: 'sushi', size: 'unknown', count: [3, 5] })),
    { ...candidate('芋头扣肉', 130, 200, evidence({ group: 'pork', kind: 'mixed' })),
      kcal: null, protein_g: null, fat_g: null, carbs_g: null },
    candidate('蘸汁', 8, 10, evidence({ group: 'dip', kind: 'sauce', basis: '盘边有少量沾汁' })),
  );
  assert.deepEqual(result.food_items.map(f => f.display_name), ['蘸汁']);
  assert.ok(result.food_items[0]!.portion_upper_g > result.food_items[0]!.portion_lower_g);
  assert.equal(result.excluded_items?.length, 2);
});

test('有宏量依据时校正不一致的 AI 热量，混合菜不会冒用参考条目', () => {
  const result = estimate({
    ...candidate('酱油炒饭', 180, 500, evidence({ kind: 'staple' }), '炒'),
    nutrition_reference: 'plain_rice', protein_g: 7, fat_g: 8, carbs_g: 35,
  });
  assert.equal(result.food_items[0]?.kcal, 240);
  assert.equal(result.food_items[0]?.nutrition_reference, undefined);
  assert.equal(result.portion_warning, true);
});

test('结构化数量拒绝非整数或倒序范围，未知数量可以省略', () => {
  for (const count of [[3.5, 6], [6, 3]] as [number, number][]) {
    const input = candidate('包子', 130, 200, evidence({ kind: 'bun', count }));
    assert.equal(parseFoodRecognition(JSON.stringify(meal([input]))).ok, false);
  }
  const result = estimate(candidate('包子', 130, 200, evidence({ kind: 'bun', size: 'unknown' })));
  assert.equal(result.food_items[0]?.portion?.count, undefined);
  assert.equal(result.portion_warning, true);
});

test('只有无法归属的食物时保存识别证据，餐食热量仍为未知且不重试', async () => {
  const { record, dashboard, rows } = await recognize([
    { display_name: '桌中炖菜', portion: evidence({ kind: 'mixed', scope: 'shared' }) },
  ]);
  assert.equal(rows.length, 0);
  assert.equal(dashboard.total, null);
  assert.equal(dashboard.incompleteCount, 1);
  const result = JSON.parse(record.result_json!);
  assert.equal(result.portion_warning, true);
  assert.equal(result.excluded_items[0].display_name, '桌中炖菜');
});

test('自愿补充说明后替换旧快照并用新份量重算，保留旧识别供追踪', async () => {
  const env = await makeEnv();
  try {
    env.enableAi();
    const photo = await writeFakePhoto(env.srcDir, 'correction.jpg');
    const { mealId } = await submitPhoto(env.deps, { clientOpId: 'portion-correction', sourceUri: photo,
      captureSource: 'camera', width: 320, height: 240, capturedAtUtc: null });
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 195);

    env.clock.t += 1;
    await queueMealCorrection(env.deps.db, { mealId, jobId: 'portion-corrected', description: '白煮蛋',
      promptVersion: PROMPT_VERSION, now: env.clock.t, keyInstanceId: (await env.deps.visionGateway?.identity())! });
    env.setResponder(async () => okCompletion(JSON.stringify(meal([
      candidate('白煮蛋', 200, 310, evidence({ kind: 'egg', count: [2, 2], unit_g: [45, 55] })),
    ]))));
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    assert.equal(env.calls.length, 2);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total?.kcal, 155);
    const snapshots = await env.deps.db.getAllAsync<{ status: string; kcal_est: number }>(
      'SELECT status, kcal_est FROM food_items ORDER BY meal_revision');
    assert.deepEqual(snapshots.map(row => [row.status, row.kcal_est]), [['deleted', 195], ['active', 155]]);
  } finally {
    env.cleanup();
  }
});

const fishClue = {
  display_name: '香辣烤鱼', visual_evidence: '主盘可见整鱼、红油和辣椒', preparation: '烤',
  portion_estimable: false, intake_estimable: false,
  exclusion_reason: '无法确定可食份量及本人摄入', portion: evidence({ kind: 'mixed', scope: 'uncertain', basis: '' }),
};

test('FOOD-2 烤鱼份量未知：重开详情保留视觉和做法，统计无热量，原餐不会因重拍被自动清除', async () => {
  const result = await recognize([fishClue]);
  assert.equal(result.status.kind, 'recognized_unestimated');
  assert.equal(result.status.counted, false);
  assert.equal(suggestsRetake(result.status), false);
  assert.equal(result.discardable, false);
  assert.equal(result.rows.length, 0);
  assert.equal(result.dashboard.total, null);
  assert.deepEqual(result.reopened.meal?.names, ['香辣烤鱼']);
  assert.deepEqual(JSON.parse(result.reopened.record!.result_json!).excluded_items, [fishClue]);
});

test('FOOD-2 共享烤鱼与火锅保留名称，即使 AI 提供整盘重量也不计入', async () => {
  const shared = evidence({ kind: 'mixed', scope: 'shared' });
  const result = await recognize([
    { ...candidate('香辣烤鱼', 900, 1500, shared, '烤'), portion_estimable: true, intake_estimable: false },
    { display_name: '火锅', portion: { ...shared, group: 'pot' } },
  ]);
  assert.equal(result.status.kind, 'recognized_unestimated');
  assert.deepEqual(result.dashboard.meals[0]?.names, ['香辣烤鱼', '火锅']);
  const [fish] = JSON.parse(result.record.result_json!).excluded_items;
  assert.equal(fish.portion_estimable, true);
  assert.equal(fish.intake_estimable, false);
  assert.equal(result.dashboard.total, null);
});

test('FOOD-2 个人白饭和共享麻辣香锅混合时只汇总个人白饭', async () => {
  const result = await recognize([
    candidate('白米饭', 100, 130, evidence({ kind: 'staple', group: 'rice' }), '蒸'),
    { ...fishClue, display_name: '麻辣香锅', portion: { ...fishClue.portion, scope: 'shared' } },
  ]);
  assert.equal(result.status.kind, 'estimated');
  assert.equal(result.dashboard.total?.kcal, 130);
  assert.equal(result.rows.length, 1);
  assert.equal(result.reopened.meal?.recognition?.unestimatedCount, 1);
});

test('FOOD-2 真实无食物的合成响应仍显示未识别，并允许重拍', async () => {
  const result = await recognize([]);
  assert.equal(result.status.kind, 'no_food');
  assert.equal(result.discardable, true);
});

test('FOOD-2 只有广告菜名的合成响应没有食物，背景和重复候选不升级为已识别本餐', async () => {
  const result = await recognize([
    { ...fishClue, portion: { ...fishClue.portion, scope: 'background' } },
    { ...fishClue, portion: { ...fishClue.portion, scope: 'duplicate' } },
  ]);
  assert.equal(result.status.kind, 'no_food');
  assert.deepEqual(result.reopened.meal?.names, []);
});

test('FOOD-2 非法 JSON 与本机写入失败独立报告技术异常，各只发送一次', async () => {
  const invalid = await recognize([], '{not JSON');
  assert.equal(invalid.record.last_error_class, 'response_parse');
  assert.equal(invalid.status.kind, 'failed');
  const unsaved = await recognize([candidate('白米饭', 100, 130, evidence({ kind: 'staple' }), '蒸')], undefined, true);
  assert.equal(unsaved.record.last_error_class, 'result_save');
  assert.equal(unsaved.status.kind, 'failed');
  assert.equal(unsaved.rows.length, 0);
});

test('FOOD-1 仅未估算证据的重新识别失败后仍保留原证据', async () => {
  const env = await makeEnv();
  try {
    env.enableAi();
    env.setResponder(async () => okCompletion(JSON.stringify(meal([fishClue]))));
    const photo = await writeFakePhoto(env.srcDir, 'evidence-only.jpg');
    const { mealId } = await submitPhoto(env.deps, { clientOpId: 'evidence-only', sourceUri: photo,
      captureSource: 'camera', width: 320, height: 240, capturedAtUtc: null });
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    const before = (await findMealRecord(env.deps.db, mealId))!;
    const beforeExcluded = JSON.parse(before.result_json!).excluded_items;
    assert.equal(beforeExcluded[0].display_name, '香辣烤鱼');

    env.setResponder(async () => ({ status: 400, body: '{}' }));
    await queueMealCorrection(env.deps.db, { mealId, jobId: 'evidence-failed', description: '再试一次',
      promptVersion: PROMPT_VERSION, now: ++env.clock.t, keyInstanceId: (await env.deps.visionGateway?.identity())! });
    await runPendingJobs(env.deps);

    const after = (await findMealRecord(env.deps.db, mealId))!;
    assert.deepEqual(JSON.parse(after.result_json!).excluded_items, beforeExcluded);
    assert.equal((await loadDashboard(env.deps.db, env.clock.t, 480)).total, null);
  } finally { env.cleanup(); }
});

const wholeFish = candidate('香辣烤鱼', 400, 800, evidence({
  scope: 'whole_dish', kind: 'mixed', size: 'large', group: 'fish',
  basis: '按盘和餐具估计可食鱼肉，扣除骨刺和剩余油汁',
}), '烤');

test('FOOD-3 本餐共享主菜有整份估算，缺证据或异常密度时只保留名称', async () => {
  const whole = await recognize([wholeFish]);
  assert.equal(whole.status.kind, 'estimated');
  assert.equal(whole.dashboard.total?.kcal, 800);
  assert.equal(whole.dashboard.total?.low, 640);
  assert.equal(whole.dashboard.total?.high, 960);
  assert.equal(JSON.parse(whole.record.snapshot_foods_json!)[0].intake_ratio, 1);
  for (const fish of [
    { ...wholeFish, visual_evidence: '' },
    { ...wholeFish, kcal: 2800, protein_g: 40, fat_g: 280, carbs_g: 30 },
  ]) {
    const uncertain = await recognize([fish]);
    assert.equal(uncertain.status.kind, 'recognized_unestimated');
    assert.equal(uncertain.dashboard.total, null);
  }
});

test('FOOD-3 每道菜独立保存比例，从原估算缩放并在重开详情后与首页一致', async () => {
  const env = await makeEnv();
  try {
    env.enableAi();
    const rice = candidate('白米饭', 100, 130, evidence({ kind: 'staple', group: 'rice' }), '蒸');
    env.setResponder(async () => okCompletion(JSON.stringify(meal([wholeFish, rice]))));
    const photo = await writeFakePhoto(env.srcDir, 'food3.jpg');
    const { mealId } = await submitPhoto(env.deps, { clientOpId: 'food3', sourceUri: photo,
      captureSource: 'camera', width: 320, height: 240, capturedAtUtc: null });
    assert.equal((await runPendingJobs(env.deps)).completed, 1);
    const { id } = (await env.deps.db.getFirstAsync<{ id: string }>("SELECT id FROM food_items WHERE display_name='香辣烤鱼'"))!;
    const read = () => loadDashboard(env.deps.db, env.clock.t, 480);
    const baseline = (await read()).total!;
    const savedResult = (await findMealRecord(env.deps.db, mealId))!.result_json;
    for (const ratio of [0.5, 0.25, 1] as const) {
      await setFoodIntake(env.deps.db, mealId, id, ratio, ++env.clock.t);
      const reader = createMealDetailReader({ db: env.deps.db, now: env.deps.now,
        tzOffsetMin: () => 480, verifiedKeyInstance: async () => env.deps.visionGateway?.identity() ?? null });
      const reopened = await reader.read(mealId);
      assert.deepEqual(reopened.meal?.nutrition, (await read()).total);
      const snapshots = JSON.parse(reopened.record!.snapshot_foods_json!) as { id: string; display_name: string; intake_ratio: number; estimated_portion_g: number; kcal: number }[];
      const fish = snapshots.find(food => food.id === id)!;
      const riceRow = snapshots.find(food => food.display_name === '白米饭')!;
      if (ratio === 0.5) {
        const restarted = await openNodeDb(env.dbPath);
        try {
          const saved = await findMealRecord(restarted.db, mealId);
          assert.ok(JSON.parse(saved!.snapshot_foods_json!).some((food: { id: string; intake_ratio: number }) => food.id === id && food.intake_ratio === 0.5));
          assert.deepEqual((await loadDashboard(restarted.db, env.clock.t, 480)).total, reopened.meal?.nutrition);
        } finally { restarted.close(); }
      }
      assert.equal(fish.intake_ratio, ratio);
      assert.equal(fish.estimated_portion_g, 400 * ratio);
      assert.equal(fish.kcal, 800 * ratio);
      assert.equal(riceRow.kcal, 130);
      assert.equal(riceRow.intake_ratio, 1);
      const expected = { kcal: 800 * ratio + 130, low: 640 * ratio + 104, high: 960 * ratio + 156,
        protein: 40 * ratio + 2.69, fat: (800 / 30) * ratio + 0.28, carbs: 100 * ratio + 28.17 };
      for (const key of Object.keys(expected) as (keyof typeof expected)[])
        assert.ok(Math.abs(reopened.meal!.nutrition![key] - expected[key]) < 1e-8, key);
    }
    assert.deepEqual((await read()).total, baseline);
    assert.equal((await findMealRecord(env.deps.db, mealId))!.result_json, savedResult);
    await assert.rejects(setFoodIntake(env.deps.db, 'other-meal', id, 0.5, env.clock.t), /已更新/);
    assert.equal(env.calls.length, 1);
  } finally { env.cleanup(); }
});
