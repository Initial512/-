import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askRecipeAssistant, type RecipeAskResult } from '../src/application/recipeAssistant.ts';
import { clearAllData } from '../src/application/clearData.ts';
import { RECIPES } from '../src/domain/recipes/catalog.ts';
import { NO_RELIABLE_RESULT, mentionsAlcohol, parseRecommendation, type RecipeExchange } from '../src/domain/recipes/recommendation.ts';
import { MAX_INGREDIENTS_PER_RECIPE, RECIPE_SYSTEM_PROMPT, buildRecipeRequestBody } from '../src/infrastructure/deepseek/recipeRequest.ts';
import { getKeyPauseReason, setKeyPauseReason } from '../src/infrastructure/persistence/mealRepository.ts';
import { describeAskFailure } from '../src/features/recipes/assistantCopy.ts';
import { TEST_KEY, hangUntilAborted, makeEnv, okCompletion, type TestEnv } from './helpers/nodeAdapters.ts';

const id = (name: string) => RECIPES.find(r => r.name === name)!.id;
const reply = (names: string[], text = '按你的需求挑了几道。') => JSON.stringify({ reply: text, recommendations: names.map(n => ({ id: id(n), reason: `${n}符合需求` })) });
const rows = (env: TestEnv) => env.deps.db.getAllAsync<{ outcome: string; turn: number; input_chars: number; error_class: string | null; key_instance_id: string; notice_version: string }>(
  'SELECT outcome, turn, input_chars, error_class, key_instance_id, notice_version FROM recipe_ai_requests ORDER BY rowid').then(list => list.map(row => ({ ...row })));

async function withEnv(run: (env: TestEnv) => Promise<void>, key = true): Promise<void> {
  const env = await makeEnv();
  try {
    if (key) { await env.deps.keys.save(TEST_KEY); await env.deps.keys.markVerified(env.clock.t); }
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

test('请求体只有规则、食谱库文字和本次对话：没有图片，酒类带标记，追问带上此前的问答', () => {
  const history: RecipeExchange[] = [{ question: '有鸡蛋', answer: { reply: '可以做这道。', picks: [{ id: id('炒滑蛋'), reason: '只要鸡蛋' }] } }];
  const body = buildRecipeRequestBody(history, '换个不辣的');
  const messages = body.messages as { role: string; content: unknown }[];
  assert.deepEqual(messages.map(m => m.role), ['system', 'user', 'assistant', 'user']);
  assert.ok(messages.every(m => typeof m.content === 'string'));
  assert.equal(messages[1]!.content, '有鸡蛋');
  assert.equal(messages[2]!.content, JSON.stringify({ reply: '可以做这道。', recommendations: history[0]!.answer.picks }));
  assert.equal(messages[3]!.content, '换个不辣的');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.doesNotMatch(JSON.stringify(body), /image_url|base64|https?:/);
  for (const recipe of RECIPES) assert.ok(RECIPE_SYSTEM_PROMPT.includes(`${recipe.id}|${recipe.name}|`), recipe.name);
  // 每道菜只带前几个主料：整份目录每次都要发，原料是其中最长的一列。
  const catalogLines = RECIPE_SYSTEM_PROMPT.split('\n').filter(line => /^r[0-9a-f]+\|/.test(line));
  assert.equal(catalogLines.length, RECIPES.length);
  for (const recipe of RECIPES) assert.ok(catalogLines.some(line => line.startsWith(`${recipe.id}|`) && line.endsWith(`|${recipe.ingredients.slice(0, MAX_INGREDIENTS_PER_RECIPE).join('、')}`)), recipe.name);
  assert.ok(RECIPE_SYSTEM_PROMPT.length < 15_000, `prompt ${RECIPE_SYSTEM_PROMPT.length} chars`);
  assert.match(RECIPE_SYSTEM_PROMPT, new RegExp(`${id('金汤力')}\\|金汤力\\|饮品\\[含酒精\\]`));
  assert.match(RECIPE_SYSTEM_PROMPT, new RegExp(`${id('柠檬水')}\\|柠檬水\\|饮品\\|`));
  assert.match(RECIPE_SYSTEM_PROMPT, /信息不足以确认/);
  assert.match(RECIPE_SYSTEM_PROMPT, /不要硬凑/);
});

test('每次发送先落一条授权记录，只发一次请求；连续追问带历史', async () => {
  await withEnv(async env => {
    env.setResponder(async () => okCompletion(reply(['炒滑蛋'])));
    const first = await askRecipeAssistant(env.deps, [], '  有鸡蛋，做个快手菜  ');
    assert.deepEqual(first, { kind: 'ok', answer: { reply: '按你的需求挑了几道。', picks: [{ id: id('炒滑蛋'), reason: '炒滑蛋符合需求' }] } });
    assert.equal(env.calls.length, 1);
    assert.equal(env.calls[0]!.headers.Authorization, `Bearer ${TEST_KEY}`);
    const history: RecipeExchange[] = [{ question: '有鸡蛋，做个快手菜', answer: (first as Extract<RecipeAskResult, { kind: 'ok' }>).answer }];
    env.setResponder(async () => okCompletion(reply(['西红柿炒鸡蛋'])));
    assert.equal((await askRecipeAssistant(env.deps, history, '再来一道')).kind, 'ok');
    const sent = (env.calls[1]!.body as { messages: { role: string; content: string }[] }).messages;
    assert.deepEqual(sent.slice(1).map(m => [m.role, m.content.slice(0, 9)]), [['user', '有鸡蛋，做个快手菜'], ['assistant', '{"reply":'], ['user', '再来一道']]);
    const instance = await env.deps.keys.verifiedInstance();
    assert.deepEqual(await rows(env), [
      { outcome: 'succeeded', turn: 1, input_chars: 9, error_class: null, key_instance_id: instance, notice_version: 'recipe-send-v2' },
      { outcome: 'succeeded', turn: 2, input_chars: 4, error_class: null, key_instance_id: instance, notice_version: 'recipe-send-v2' },
    ]);
    // 授权表不保存用户输入或返回内容。
    const dump = JSON.stringify(await env.deps.db.getAllAsync('SELECT * FROM recipe_ai_requests'));
    assert.doesNotMatch(dump, /鸡蛋|炒滑蛋|sk-test/);
  });
});

test('没有 Key、Key 暂停或未验证、离线时不发送，也不记授权', async () => {
  await withEnv(async env => {
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'no_key' });
    await env.deps.keys.save(TEST_KEY);
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'key_paused' });
    await env.deps.keys.markVerified(env.clock.t);
    await setKeyPauseReason(env.deps.db, 'auth');
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'key_paused' });
    await setKeyPauseReason(env.deps.db, null);
    env.online.v = false;
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'offline' });
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '   '), { kind: 'unavailable' });
    assert.equal(env.calls.length, 0);
    assert.deepEqual(await rows(env), []);
    assert.equal(describeAskFailure({ kind: 'no_key' }).action, 'aiKey');
    assert.equal(describeAskFailure({ kind: 'offline' }).text, '暂时无法连接 AI，请稍后再试');
  }, false);
});

test('失败不自动重试：网络失败记为送达不确定，服务端错误记为失败，Key 无效时暂停', async () => {
  await withEnv(async env => {
    env.setResponder(async () => { throw new TypeError('Network request failed'); });
    const network = await askRecipeAssistant(env.deps, [], '吃什么');
    assert.deepEqual(network, { kind: 'failed', errorClass: 'network', delivery: 'uncertain', keyPaused: false });
    assert.match(describeAskFailure(network as Exclude<RecipeAskResult, { kind: 'ok' }>).text, /可能已送达并计费/);

    env.setResponder(async () => ({ status: 500, body: '{"error":{"message":"oops"}}' }));
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'failed', errorClass: 'server', delivery: 'sent', keyPaused: false });

    env.setResponder(async () => okCompletion('这不是 JSON'));
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'failed', errorClass: 'response_parse', delivery: 'sent', keyPaused: false });

    env.setResponder(async () => ({ status: 401, body: '{"error":{"message":"bad key"}}' }));
    const auth = await askRecipeAssistant(env.deps, [], '吃什么');
    assert.deepEqual(auth, { kind: 'failed', errorClass: 'auth', delivery: 'sent', keyPaused: true });
    assert.equal(await getKeyPauseReason(env.deps.db), 'auth');
    assert.equal(describeAskFailure(auth as Exclude<RecipeAskResult, { kind: 'ok' }>).action, 'aiKey');
    // 暂停后再点发送：不再发请求。
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'key_paused' });

    assert.equal(env.calls.length, 4);
    assert.deepEqual((await rows(env)).map(r => [r.outcome, r.error_class]),
      [['delivery_uncertain', 'network'], ['failed', 'server'], ['succeeded', 'response_parse'], ['failed', 'auth']]);
  });
});

test('授权落库后写结果失败：补记为送达不确定，不让记录停在 authorized', async () => {
  await withEnv(async env => {
    env.setResponder(async () => okCompletion(reply(['炒滑蛋'])));
    const runAsync = env.deps.db.runAsync.bind(env.deps.db);
    let failed = false;
    env.deps.db.runAsync = (async (sql: string, params?: never[]) => {
      if (!failed && /UPDATE recipe_ai_requests/.test(sql)) { failed = true; throw new Error('disk I/O error'); }
      return runAsync(sql, params);
    }) as typeof env.deps.db.runAsync;
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '吃什么'), { kind: 'failed', errorClass: 'unknown', delivery: 'uncertain', keyPaused: false });
    assert.equal(env.calls.length, 1);
    assert.deepEqual((await rows(env)).map(r => [r.outcome, r.error_class]), [['delivery_uncertain', 'unknown']]);
  });
});

test('在途请求可通过信号取消；同一时刻只有一个请求；清除数据会删掉授权记录', async () => {
  await withEnv(async env => {
    env.setResponder((_, signal) => hangUntilAborted(signal));
    const controller = new AbortController();
    const pending = askRecipeAssistant(env.deps, [], '吃什么', controller.signal);
    assert.deepEqual(await askRecipeAssistant(env.deps, [], '第二条'), { kind: 'busy' });
    await new Promise(resolve => setTimeout(resolve, 20));
    controller.abort();
    assert.deepEqual(await pending, { kind: 'failed', errorClass: 'cancelled', delivery: 'uncertain', keyPaused: false });
    assert.equal(env.calls.length, 1);
    assert.deepEqual((await rows(env)).map(r => r.outcome), ['delivery_uncertain']);
    await clearAllData(env.deps);
    assert.deepEqual(await rows(env), []);
  });
});

test('S-02 BYOK 授权写入等待期间取消：不进入 fetch 且授权行记 not_sent', async () => {
  await withEnv(async env => {
    const writeStarted = Promise.withResolvers<void>();
    const releaseWrite = Promise.withResolvers<void>();
    const runAsync = env.deps.db.runAsync.bind(env.deps.db);
    let hold = true;
    env.deps.db.runAsync = (async (sql: string, params?: never[]) => {
      if (hold && /INSERT INTO recipe_ai_requests/.test(sql)) {
        hold = false;
        writeStarted.resolve();
        await releaseWrite.promise;
      }
      return runAsync(sql, params);
    }) as typeof env.deps.db.runAsync;
    const controller = new AbortController();
    const pending = askRecipeAssistant(env.deps, [], '吃什么', controller.signal);
    await writeStarted.promise;
    controller.abort();
    releaseWrite.resolve();
    assert.deepEqual(await pending, { kind: 'failed', errorClass: 'cancelled', delivery: 'not_sent', keyPaused: false });
    assert.equal(env.calls.length, 0);
    assert.deepEqual((await rows(env)).map(r => [r.outcome, r.error_class]), [['not_sent', 'cancelled']]);
  });
});

for (const question of ['不要酒', '推荐无酒精饮料', '我不喝酒', '不想喝酒', '不要酒，推荐无酒精饮料', '不想喝长岛冰茶']) {
  test(`B-02 当前否定要求排除酒精候选：${question}`, () => {
    const answer = parseRecommendation(reply(['长岛冰茶', '金汤力', '柠檬水']), [question]);
    assert.deepEqual(answer?.picks.map(p => p.id), [id('柠檬水')]);
  });
}

test('B-02 最新限制覆盖历史允许，全部过滤时不放回候选', async () => {
  await withEnv(async env => {
    env.setResponder(async () => okCompletion(reply(['长岛冰茶'])));
    const first = await askRecipeAssistant(env.deps, [], '推荐一款鸡尾酒');
    assert.equal(first.kind, 'ok');
    if (first.kind !== 'ok') throw new Error('fixture request failed');
    assert.deepEqual(first.answer.picks.map(p => p.id), [id('长岛冰茶')]);
    const question = '算了，我不想喝酒，推荐其他饮料';
    const second = await askRecipeAssistant(env.deps, [{ question: '推荐一款鸡尾酒', answer: first.answer }], question);
    assert.deepEqual(second, { kind: 'ok', answer: { reply: NO_RELIABLE_RESULT, picks: [] } });
    assert.equal(env.calls.length, 2, '每次用户发送仅一次 Mock 请求，无自动补偿请求');
    const messages = (env.calls[1]!.body as { messages: { role: string; content: string }[] }).messages;
    assert.equal(messages.at(-1)?.content, question);
    assert.equal(messages[1]?.content, '推荐一款鸡尾酒');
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
