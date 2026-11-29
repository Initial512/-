import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askRecipeAssistant } from '../src/application/recipeAssistant.ts';
import { createRemoteRecipeCatalog } from '../src/infrastructure/recipes/remoteCatalog.ts';
import { RECIPES } from '../src/domain/recipes/catalog.ts';
import { NO_RELIABLE_RESULT, mentionsAlcohol, parseRecommendation, type RecipeExchange } from '../src/domain/recipes/recommendation.ts';
import { makeEnv, okCompletion, type TestEnv } from './helpers/nodeAdapters.ts';

const id = (name: string) => RECIPES.find(r => r.name === name)!.id;
const reply = (names: string[], text = '按你的需求挑了几道。') => JSON.stringify({ reply: text, recommendations: names.map(n => ({ id: id(n), reason: `${n}符合需求` })) });
const rows = (env: TestEnv) => env.deps.db.getAllAsync<{ outcome: string; turn: number; input_chars: number; error_class: string | null; key_instance_id: string; notice_version: string }>(
  'SELECT outcome, turn, input_chars, error_class, key_instance_id, notice_version FROM recipe_ai_requests ORDER BY rowid').then(list => list.map(row => ({ ...row })));

async function withEnv(run: (env: TestEnv) => Promise<void>, key = true): Promise<void> {
  const env = await makeEnv();
  try {
    if (key) { env.enableAi(); }
    await run(env);
  } finally { env.cleanup(); }
}

test('结果校验：只保留本地目录里存在的食谱，去重，最多 3 道', () => {
  const content = JSON.stringify({ reply: '  看看这些。 ', recommendations: [
    { id: id('可乐鸡翅'), reason: '有鸡翅' }, { id: 'r00000000', reason: '编造的' }, { id: id('可乐鸡翅'), reason: '重复' },
    { id: id('回锅肉'), reason: ' 下饭 ' }, { id: id('麻婆豆腐') }, { id: id('炒滑蛋'), reason: '快' }, { id: id('宫保鸡丁'), reason: '第四道' },
  ] });
  assert.deepEqual(parseRecommendation(content, ['想吃肉']), { reply: '看看这些。', picks: [
    { id: id('可乐鸡翅'), reason: '有鸡翅' }, { id: id('回锅肉'), reason: '下饭' }, { id: id('炒滑蛋'), reason: '快' },
  ] });
  assert.equal(parseRecommendation('不是 JSON', []), null);
  assert.equal(parseRecommendation('{"reply":"x"}', []), null);
  assert.deepEqual(parseRecommendation('```json\n{"reply":"库里没有合适的甜汤。","recommendations":[]}\n```', ['x']), { reply: '库里没有合适的甜汤。', picks: [] });
  // 推荐全部无效时不沿用模型的总述。
  assert.deepEqual(parseRecommendation(JSON.stringify({ reply: '强烈推荐！', recommendations: [{ id: 'r00000000', reason: 'x' }] }), ['x']), { reply: NO_RELIABLE_RESULT, picks: [] });
});

test('酒类饮品只有明确要酒或点名时才保留；做菜用酒的说法不算', () => {
  assert.equal(mentionsAlcohol(['想喝点酒']), true);
  assert.equal(mentionsAlcohol(['教我调酒']), true);
  assert.equal(mentionsAlcohol(['不要放料酒的菜', '啤酒鸭怎么做', '来点饮料']), false);
  const content = reply(['金汤力', '柠檬水']);
  assert.deepEqual(parseRecommendation(content, ['推荐个夏天的饮品'])?.picks.map(p => p.id), [id('柠檬水')]);
  assert.deepEqual(parseRecommendation(content, ['推荐个饮品', '想小酌一杯'])?.picks.map(p => p.id), [id('金汤力'), id('柠檬水')]);
  assert.deepEqual(parseRecommendation(reply(['Mojito莫吉托']), ['mojito 怎么做'])?.picks.map(p => p.id), [id('Mojito莫吉托')]);
  assert.deepEqual(parseRecommendation(reply(['金汤力']), ['解暑的']), { reply: NO_RELIABLE_RESULT, picks: [] });
  assert.equal(RECIPES.filter(r => r.alcoholic).every(r => r.category === 'drink'), true);
  assert.deepEqual(RECIPES.filter(r => r.alcoholic).map(r => r.name).sort(),
    ['B52轰炸机', 'Mojito莫吉托', '可乐桶', '海边落日', '菠萝咖啡特调', '酒酿醪糟', '酸梅汤（半成品加工）', '金汤力', '金菲士', '长岛冰茶'].sort());
});

for (const question of ['不要酒', '推荐无酒精饮料', '我不喝酒', '不想喝酒', '不要酒，推荐无酒精饮料', '不想喝长岛冰茶']) {
  test(`B-02 当前否定要求排除酒精候选：${question}`, () => {
    const answer = parseRecommendation(reply(['长岛冰茶', '金汤力', '柠檬水']), [question]);
    assert.deepEqual(answer?.picks.map(p => p.id), [id('柠檬水')]);
  });
}

test('B-02 最新限制覆盖历史允许，全部过滤时不放回候选', async () => {
  await withEnv(async env => {
    const catalogRows = RECIPES.filter(recipe => recipe.name === '长岛冰茶').map(recipe => ({ ...recipe, cover_revision: 'a'.repeat(24) }));
    env.deps.recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://recipes.example.test', async () => true,
      async input => Response.json(String(input).endsWith(catalogRows[0]!.id) ? catalogRows[0] : { catalog_version: 'synthetic', recipes: catalogRows }));
    env.setResponder(async () => okCompletion(reply(['长岛冰茶'])));
    const first = await askRecipeAssistant(env.deps, [], '推荐一款鸡尾酒');
    assert.equal(first.kind, 'ok');
    if (first.kind !== 'ok') throw new Error('fixture request failed');
    assert.deepEqual(first.answer.picks.map(p => p.id), [id('长岛冰茶')]);
    const question = '算了，我不想喝酒，推荐其他饮料';
    const second = await askRecipeAssistant(env.deps, [{ question: '推荐一款鸡尾酒', answer: first.answer }], question);
    assert.deepEqual(second, { kind: 'ok', answer: { reply: NO_RELIABLE_RESULT, picks: [] } });
    assert.equal(env.calls.length, 2, '每次用户发送仅一次 Mock 请求，无自动补偿请求');
    const request = env.calls[1]!.body as { question: string; history: RecipeExchange[] };
    assert.equal(request.question, question);
    assert.equal(request.history[0]?.question, '推荐一款鸡尾酒');
    assert.equal((await rows(env)).length, 2);
  });
});

for (const question of ['酒', '酒精是什么', '我对酒精过敏', '做菜可以用料酒吗', '黄酒炖肉配什么饮料', '推荐饮品']) {
  test(`B-02 不明确或烹饪用酒不授予酒类许可：${question}`, () => {
    assert.equal(mentionsAlcohol([question]), false);
    assert.deepEqual(parseRecommendation(reply(['金汤力', '柠檬水', '可乐鸡翅']), [question])?.picks.map(p => p.id), [id('柠檬水'), id('可乐鸡翅')]);
  });
}

for (const question of ['推荐一款鸡尾酒', '我想喝含酒精饮料', '教我调酒', '想小酌一杯', 'mojito 怎么做', '长岛冰茶怎么做']) {
  test(`B-02 当前明确请求或直接点名保留原有能力：${question}`, () => {
    const name = question.includes('mojito') ? 'Mojito莫吉托' : '长岛冰茶';
    assert.deepEqual(parseRecommendation(reply([name]), ['我不喝酒', question])?.picks.map(p => p.id), [id(name)]);
  });
}

for (const question of ['不要酒，但推荐长岛冰茶', '推荐无酒精的 mojito', '长岛冰茶不想喝', '不想喝长岛冰茶，推荐鸡尾酒']) {
  test(`B-02 否定约束优先于点名或通用请求：${question}`, () => {
    const name = question.includes('mojito') ? 'Mojito莫吉托' : '长岛冰茶';
    assert.deepEqual(parseRecommendation(reply([name]), ['推荐鸡尾酒', question]), { reply: NO_RELIABLE_RESULT, picks: [] });
  });
}

test('B-02 旧对话不为当前模糊请求授予酒类许可，普通菜与烹饪用酒菜不受影响', () => {
  const dish = RECIPES.find(r => !r.alcoholic && r.ingredients.some(ingredient => ingredient.includes('料酒')))!;
  assert.ok(dish);
  const content = JSON.stringify({ reply: '试试这些', recommendations: [
    { id: id('金汤力'), reason: '模型误选酒类' }, { id: dish.id, reason: '普通菜肴' }, { id: id('炒滑蛋'), reason: '普通快手菜' },
    { id: 'r00000000', reason: '无效 ID' },
  ] });
  assert.deepEqual(parseRecommendation(content, ['推荐鸡尾酒', '换个饮品'])?.picks.map(p => p.id), [dish.id, id('炒滑蛋')]);
  assert.deepEqual(parseRecommendation(content, ['不要酒'])?.picks.map(p => p.id), [dish.id, id('炒滑蛋')]);
});

test('B-02 目录内所有已标记酒精饮品均受否定保护，直接点名仍可明确请求', () => {
  const drinks = RECIPES.filter(recipe => recipe.alcoholic);
  for (const question of ['不要酒', '推荐无酒精饮料', '我不喝酒', '不想喝酒']) {
    assert.deepEqual(parseRecommendation(reply(drinks.map(recipe => recipe.name)), [question]), { reply: NO_RELIABLE_RESULT, picks: [] });
  }
  for (const drink of drinks) {
    assert.deepEqual(parseRecommendation(reply([drink.name]), [`${drink.name}怎么做`])?.picks.map(p => p.id), [drink.id]);
    assert.deepEqual(parseRecommendation(reply([drink.name]), [`不想喝${drink.name}`]), { reply: NO_RELIABLE_RESULT, picks: [] });
  }
});
