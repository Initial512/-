import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RECIPES } from '../src/domain/recipes/catalog.ts';
import { cleanAmount, cleanName, parseDuration, parseServings, splitTools, stripDurationClauses, stripNotes } from '../src/domain/recipes/clean.ts';
import { RECIPE_OVERRIDES } from '../src/domain/recipes/overrides.ts';
import { cleanIngredient, spanText, splitIngredient, structureRecipe, type IngredientRow } from '../src/domain/recipes/structure.ts';
import { parseTutorial, type TutorialBlock } from '../src/domain/recipes/tutorial.ts';

const recipe = (name: string) => RECIPES.find(r => r.name === name)!;
const view = (name: string) => structureRecipe(recipe(name).tutorial, name);
const items = (name: string) => view(name).ingredients.filter((e): e is IngredientRow => e.kind === 'item');
const row = (name: string, ingredient: string) => items(name).find(e => e.name === ingredient);
const norm = (text: string) => text.replace(/[\s：:]/g, '').toLowerCase();
/** 显示宽度：汉字算 1，字母数字算半个。 */
const width = (text: string) => [...text].reduce((sum, c) => sum + (/[\u4e00-\u9fa5]/.test(c) ? 1 : 0.55), 0);
const ALL = RECIPES.map(r => ({ r, s: structureRecipe(r.tutorial, r.name) }));

test('321 份都有用料和至少一步', () => {
  for (const { r, s } of ALL) {
    assert.ok(s.ingredients.some(e => e.kind === 'item'), r.name);
    assert.ok(s.steps.some(e => e.kind === 'step'), r.name);
  }
});

test('用料和工具里没有括号备注、公式和整句说明', () => {
  const FORMULA = /[（()）[\]*×=＝]|份数|斤数|用量为|\/\s*人|男人|女人|T1|Tr\b/;
  for (const { r, s } of ALL) {
    for (const e of s.ingredients) {
      if (e.kind === 'group') { assert.ok([...e.title].length <= 12 && !/[（()）]/.test(e.title), `${r.name}: # ${e.title}`); continue; }
      assert.ok(!FORMULA.test(e.name) && !FORMULA.test(e.amount), `${r.name}: ${e.name} | ${e.amount}`);
      assert.ok(width(e.name) <= 12, `${r.name}: 名称过长 ${e.name}`);
      assert.ok([...e.amount].length <= 20, `${r.name}: 用量过长 ${e.amount}`);
      assert.ok(!/[。！]/.test(e.name + e.amount), `${r.name}: ${e.name} | ${e.amount}`);
    }
    for (const tool of s.tools) assert.ok(!/[（()）]/.test(tool) && [...tool].length <= 16, `${r.name}: 工具 ${tool}`);
  }
});

test('简介不再有难度行；读出时长的菜，简介里不再重复时长', () => {
  for (const { r, s } of ALL) {
    const intro = s.intro.map(b => (b.type === 'paragraph' || b.type === 'quote' ? spanText(b.spans) : '')).join('\n');
    assert.ok(!/预估烹饪难度/.test(intro), r.name);
    if (s.duration) assert.equal(parseDuration(intro), null, `${r.name}: ${intro}`);
  }
});

test('步骤里不再出现「份数」公式', () => {
  for (const { r, s } of ALL) for (const e of s.steps) if (e.kind === 'step') assert.ok(!/份数/.test(spanText(e.spans)), `${r.name}: ${spanText(e.spans)}`);
});

test('不丢用料：原清单里每一条都在用料、分组或工具里（人工整理过的菜除外）', () => {
  for (const { r, s } of ALL) {
    if (RECIPE_OVERRIDES[r.name]?.ingredients) continue;
    const out = [
      ...s.ingredients.map(e => norm(e.kind === 'item' ? e.name : e.title)),
      ...s.tools.map(norm),
    ];
    const bySection = new Map<string, TutorialBlock[]>();
    let section = '';
    for (const block of parseTutorial(r.tutorial)) {
      if (block.type === 'heading' && block.level <= 2) { section = spanText(block.spans).trim(); continue; }
      bySection.set(section, [...(bySection.get(section) ?? []), block]);
    }
    const calc = bySection.get('计算') ?? [];
    const source = calc.some(b => b.type === 'item' || b.type === 'table') ? calc : bySection.get('必备原料和工具') ?? [];
    for (const block of source) {
      if (block.type !== 'item') continue;
      const cleaned = cleanIngredient(spanText(block.spans));
      if (!cleaned || /工具|器具|^原料$|^食材$|^材料$/.test(cleaned.name)) continue;
      const key = norm(cleaned.name);
      assert.ok(out.some(name => name.includes(key) || key.includes(name)), `${r.name}: ${spanText(block.spans)}`);
    }
  }
});

test('不丢步骤：原「操作」里每个一级条目都是一步（人工整理过步骤的菜除外）', () => {
  for (const { r, s } of ALL) {
    if (RECIPE_OVERRIDES[r.name]?.steps) continue;
    let section = '';
    let count = 0;
    let lastWasItem = false;
    for (const block of parseTutorial(r.tutorial)) {
      if (block.type === 'heading' && block.level <= 2) { section = spanText(block.spans).trim(); continue; }
      if (section !== '操作') continue;
      if (block.type === 'item' && (block.depth === 0 || !lastWasItem)) count++;
      lastWasItem = block.type === 'item' ? true : block.type === 'heading' ? false : false;
    }
    assert.equal(s.steps.filter(e => e.kind === 'step').length, count, r.name);
  }
});

test('人工整理的菜名都存在，且每份都有用料', () => {
  for (const [name, override] of Object.entries(RECIPE_OVERRIDES)) {
    assert.equal(RECIPES.filter(r => r.name === name).length, 1, name);
    assert.ok(override.ingredients?.length || override.servings, name);
  }
});

test('stripNotes：删括号，记下可选和括号里的用量', () => {
  assert.deepEqual(stripNotes('淡奶油(whipping cream, 35% M.E)'), { text: '淡奶油', optional: false, inlineAmount: '' });
  assert.deepEqual(stripNotes('芝麻 5g （可选）'), { text: '芝麻 5g', optional: true, inlineAmount: '' });
  assert.deepEqual(stripNotes('蒜苗（约 200g，喜欢吃的可以多放）'), { text: '蒜苗', optional: false, inlineAmount: '约 200g' });
  assert.equal(stripNotes('小米辣 3 颗,切两段即可(不吃辣的可以不用').text, '小米辣 3 颗,切两段即可');
  assert.equal(stripNotes('五花肉（正宗回锅肉使用二刀肉[俗称：臀尖]制作）').text, '五花肉');
  assert.equal(stripNotes('白（红）糖 10g').text, '白糖 10g');
  assert.equal(stripNotes('青红椒 0-30g *注：不建议使用肉厚的菜椒').text, '青红椒 0-30g');
});

test('名称和用量收敛：后缀、公式、处理说明', () => {
  assert.equal(cleanName('盐的用量为'), '盐');
  assert.equal(cleanName('茄子数量'), '茄子');
  assert.equal(cleanName('牛肉量'), '牛肉');
  assert.equal(cleanName('适量'), '适量');
  assert.deepEqual(cleanAmount('3-4 个/人'), { amount: '3-4 个', perPerson: true, perServing: false });
  assert.deepEqual(cleanAmount('200 克  * 份数'), { amount: '200 克', perPerson: false, perServing: true });
  assert.equal(cleanAmount('75g = 15g * 5').amount, '75g');
  assert.equal(cleanAmount('4 颗 ,拍散备用').amount, '4 颗');
  assert.equal(cleanAmount('10g，根据个人口味加减 ±5g').amount, '10g');
  assert.equal(cleanAmount('200 毫升 普通袋装牛奶即可').amount, '200 毫升');
  assert.equal(cleanAmount('2 条,红椒 1 条').amount, '2 条，红椒 1 条');
});

test('用料行拆分：冒号、等号、空格、数量在前', () => {
  assert.deepEqual(splitIngredient('鸡翅 10 ～ 12 只'), { name: '鸡翅', amount: '10 ～ 12 只' });
  assert.deepEqual(splitIngredient('五花肉：500g'), { name: '五花肉', amount: '500g' });
  assert.deepEqual(splitIngredient('125ml 淡奶油'), { name: '淡奶油', amount: '125ml' });
  assert.deepEqual(splitIngredient('2 个大碗'), { name: '大碗', amount: '2 个' });
  // 名称以中文数字开头（五花肉、三文鱼、四季豆）时，数量在前的写法不能被当成「名称 空格 用量」。
  assert.deepEqual(splitIngredient('20-30g 五花肉'), { name: '五花肉', amount: '20-30g' });
  assert.deepEqual(splitIngredient('200g 三文鱼'), { name: '三文鱼', amount: '200g' });
  assert.deepEqual(splitIngredient('3个 四季豆'), { name: '四季豆', amount: '3个' });
  assert.deepEqual(cleanIngredient('姜 120g（分成两份，一份切片 70g，一份切丁 50g）'), { kind: 'item', name: '姜', amount: '120g', optional: false, depth: 0 });
  assert.deepEqual(cleanIngredient('猪肉 (250g)'), { kind: 'item', name: '猪肉', amount: '250g', optional: false, depth: 0 });
  assert.deepEqual(cleanIngredient('鸭肉半只（约 1kg）'), { kind: 'item', name: '鸭肉', amount: '半只', optional: false, depth: 0 });
  assert.deepEqual(cleanIngredient('两瓣大蒜'), { kind: 'item', name: '大蒜', amount: '两瓣', optional: false, depth: 0 });
});

test('份量和时长识别', () => {
  assert.equal(parseServings('每次制作前需要确定计划做几份。一份正好够 2 个人吃。'), '2 人份');
  assert.equal(parseServings('以下约莫 2~3 人份。'), '2–3 人份');
  assert.equal(parseServings('每份：两人量'), '2 人份');
  assert.equal(parseServings('1 人食用版本'), '1 人份');
  assert.equal(parseServings('此数值大约是 3 个人的量。'), '3 人份');
  assert.equal(parseServings('1 人份 * 2 顿 = 2 人份'), '2 人份');
  assert.equal(parseServings('使用上述条件，计算出计划使用的原材料比例。'), null);
  assert.equal(parseDuration('预计备菜 7 分钟，烹饪 10 分钟，总计 17 分钟。'), '约 17 分钟');
  assert.equal(parseDuration('一般初学者只需要 1-2 小时即可完成。'), '1–2 小时');
  assert.equal(parseDuration('预计制作时间 1.5 小时（0.5 小时操作，1 小时炖煮）'), '约 1.5 小时');
  assert.equal(parseDuration('一般初学者需 2 个半小时即可完成。'), '约 2.5 小时');
  assert.equal(parseDuration('稍微有下厨经验的人半小时便可制作完毕。'), '约 30 分钟');
  assert.equal(parseDuration('准备好放入冰箱，第二天再烤。'), null);
  assert.equal(stripDurationClauses('农家一碗香是一道中等难度的菜品。预计备菜 7 分钟，烹饪 10 分钟，总计 17 分钟。'), '');
  assert.equal(stripDurationClauses('口味十分劲爆爽口。一般初学者只需要 1 小时即可完成。贼下饭~'), '口味十分劲爆爽口。贼下饭~');
  assert.deepEqual(splitTools('洗菜盆、直径 18cm 的小锅'), ['洗菜盆', '直径 18cm 的小锅']);
  assert.deepEqual(splitTools('注：如果有可能，请尽量把刀磨的锋利一些。'), []);
  assert.deepEqual(splitTools('食用油（花生油最佳）'), ['食用油']);
});

test('截图里的几道菜：分组、份量、时长、可选、括号用量', () => {
  const pork = view('小酥肉');
  assert.deepEqual(pork.ingredients.filter(e => e.kind === 'group').map(e => e.kind === 'group' && e.title), ['主料', '辅料', '葱姜水', '腌制调料']);
  assert.equal(pork.ingredients[0]!.kind, 'group');

  const bread = view('无厨师机蜂蜜面包');
  assert.deepEqual(bread.ingredients.filter(e => e.kind === 'group').map(e => e.kind === 'group' && e.title), ['面包本体', '蜂蜜水']);
  assert.equal(row('无厨师机蜂蜜面包', '芝麻')?.optional, true);
  assert.deepEqual(row('无厨师机蜂蜜面包', '牛奶'), { kind: 'item', name: '牛奶', amount: '200g', optional: false, depth: 0 });
  assert.equal(bread.duration, null);

  assert.equal(view('小炒鸡肝').servings, '2 人份');
  assert.equal(row('小炒鸡肝', '蒜苗')?.amount, '约 200g');
  assert.equal(row('小炒鸡肝', '芝麻')?.optional, true);
  assert.equal(row('咖啡椰奶冻', '淡奶油')?.amount, '125ml');
  assert.equal(view('农家一碗香').duration, '约 17 分钟');
  assert.equal(row('农家一碗香', '白糖')?.amount, '5g');
  assert.equal(view('烤鸡翅').servings, '1 人份');
  assert.equal(row('烤鸡翅', '鸡翅')?.amount, '3-4 个');
  assert.ok(!view('麻辣减脂荞麦面').tools.some(t => /pdd|购买/.test(t)));

  const tiger = view('虎皮肘子');
  assert.equal(row('虎皮肘子', '猪前肘')?.amount, '1 个');
  assert.ok(!tiger.ingredients.some(e => e.kind === 'item' && /汤匙$/.test(e.name)));
  const kungpao = view('宫保鸡丁');
  assert.deepEqual(kungpao.ingredients.filter(e => e.kind === 'group').map(e => e.kind === 'group' && e.title), ['必须配料', '进阶配料', '可选配料']);

  const porridge = view('米粥');
  assert.equal(porridge.servings, '1 人份');
  assert.deepEqual(porridge.ingredients.map(e => e.kind === 'item' && `${e.name}|${e.amount}`), ['米|80ml', '水|800ml', '植物油|8ml']);
  const steps = porridge.steps.filter(e => e.kind === 'step');
  assert.equal(steps[0]!.kind === 'step' && steps[0]!.optional, true);
  assert.ok(!steps.some(e => e.kind === 'step' && /T1|Tr|Mo|Tc/.test(spanText(e.spans))));
});

test('步骤开头的「（可选）」变成标记；「份数」公式按 1 份展开', () => {
  const tofu = view('葱煎豆腐').steps.find(e => e.kind === 'step' && /油/.test(spanText(e.spans)) && /热锅/.test(spanText(e.spans)));
  assert.ok(tofu && tofu.kind === 'step' && /加入 ?9ml 油/.test(spanText(tofu.spans)), tofu && tofu.kind === 'step' ? spanText(tofu.spans) : '');
  const optionalSteps = ALL.flatMap(({ s }) => s.steps).filter(e => e.kind === 'step' && e.optional);
  assert.ok(optionalSteps.length > 0);
  assert.ok(optionalSteps.every(e => e.kind === 'step' && !/^\s*[（(]可选/.test(spanText(e.spans))));
});
