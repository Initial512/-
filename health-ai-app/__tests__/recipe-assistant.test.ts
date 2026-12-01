import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { AccountError } from '../src/application/accounts/api.ts';
import { createVisionGateway } from '../src/application/accounts/visionGateway.ts';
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

type RecipeRequest = { method: string; operationId: string };

async function recipeRecoveryFixture(respond: (request: RecipeRequest, reads: number) => unknown) {
  const env = await makeEnv();
  const requests: RecipeRequest[] = [];
  const postStarted = Promise.withResolvers<void>();
  let reads = 0;
  const recipeCatalog = createRemoteRecipeCatalog(env.deps.db, 'https://recipes.example.test', async () => true,
    async () => Response.json({ catalog_version: 'release-1', recipes: [] }));
  const visionGateway = createVisionGateway(() => 'account', async (path, body, method) => {
    const request = { method: method ?? 'GET', operationId: method === 'POST'
      ? (body as { operation_id: string }).operation_id : path.split('/').at(-1)! };
    requests.push(request);
    if (request.method === 'POST') postStarted.resolve();
    else reads++;
    return respond(request, reads);
  });
  return { env, requests, postStarted: postStarted.promise, deps: { ...env.deps, recipeCatalog, visionGateway } };
}

const recipeSuccess = () => ({ state: 'succeeded', result: { content: '{"reply":"暂无合适食谱","recommendations":[]}' } });
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

function pollClock(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  return async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 250) {
      t.mock.timers.tick(Math.min(250, ms - elapsed));
      await turn();
    }
  };
}

test('P0-5 A 提交结果不确定时通过原 operationId 只读恢复，不再次 POST', async t => {
  const advance = pollClock(t);
  for (const scenario of ['unknown_5xx', 'network', 'delivery_uncertain'] as const) {
    const fixture = await recipeRecoveryFixture((request, reads) => {
      if (request.method === 'POST') {
        if (scenario === 'unknown_5xx') throw new AccountError(500, 'unknown_proxy_failure');
        if (scenario === 'network') throw new AccountError(0, 'network');
        return { state: 'delivery_uncertain' };
      }
      if (scenario === 'network' && reads === 1) throw new AccountError(0, 'network');
      return recipeSuccess();
    });
    const controller = new AbortController();
    try {
      const pending = await askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
      assert.ok(pending.kind === 'server_pending' && pending.resume, scenario);
      const id = fixture.requests.find(request => request.method === 'POST')!.operationId;
      assert.equal(pending.operationId, id, scenario);
      const recovered = pending.resume(controller.signal);
      await turn();
      await advance(500);
      assert.equal((await recovered).kind, 'ok', scenario);
      assert.equal(fixture.requests.filter(request => request.method === 'POST').length, 1, scenario);
      assert.ok(fixture.requests.some(request => request.method === 'GET'), scenario);
      assert.ok(fixture.requests.every(request => request.operationId === id), scenario);
      assert.equal(fixture.env.calls.length, 0, scenario);
    } finally {
      controller.abort();
      fixture.env.cleanup();
    }
  }
});

test('P0-5 B 查询暂时 404 时在原窗口约定内重试并接受原结果', async t => {
  const advance = pollClock(t);
  const fixture = await recipeRecoveryFixture((_request, reads) => {
    if (reads === 0) return { state: 'queued' };
    if (reads === 1) return { state: 'queued' };
    if (reads === 2) throw new AccountError(404, 'operation_not_found');
    return recipeSuccess();
  });
  const controller = new AbortController();
  try {
    const run = askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
    await fixture.postStarted;
    await turn();
    await advance(1_500);
    const pending = await run;
    assert.ok(pending.kind === 'server_pending' && pending.resume);
    const id = pending.operationId;
    const recovered = pending.resume(controller.signal);
    await turn();
    await advance(500);
    assert.equal((await recovered).kind, 'ok');
    assert.deepEqual(fixture.requests.map(request => request.method), ['POST', 'GET', 'GET', 'GET']);
    assert.ok(fixture.requests.every(request => request.operationId === id));
  } finally {
    controller.abort();
    fixture.env.cleanup();
  }
});

test('P0-5 D 恢复持续 404 或 delivery_uncertain 后仍用原 operationId 只读查询', async t => {
  const advance = pollClock(t);
  for (const scenario of ['not_found', 'delivery_uncertain'] as const) {
    let mode: 'pending' | 'ready' = 'pending';
    const fixture = await recipeRecoveryFixture(request => {
      if (request.method === 'POST') throw new AccountError(500, 'unknown_proxy_failure');
      if (mode === 'ready') return recipeSuccess();
      if (scenario === 'not_found') throw new AccountError(404, 'operation_not_found');
      return { state: 'delivery_uncertain' };
    });
    const controller = new AbortController();
    try {
      const pending = await askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
      assert.ok(pending.kind === 'server_pending' && pending.resume, scenario);
      const id = pending.operationId;
      const exhausted = pending.resume(controller.signal);
      await turn();
      await advance(31_000);
      const stillPending = await exhausted;
      assert.ok(stillPending.kind === 'server_pending' && stillPending.resume, scenario);
      assert.equal(stillPending.operationId, id, scenario);
      assert.equal(fixture.requests.filter(request => request.method === 'POST').length, 1, scenario);

      mode = 'ready';
      const recovered = stillPending.resume(controller.signal);
      await turn();
      await advance(500);
      assert.equal((await recovered).kind, 'ok', scenario);
      assert.equal(fixture.requests.filter(request => request.method === 'POST').length, 1, scenario);
      assert.ok(fixture.requests.every(request => request.operationId === id), scenario);
    } finally {
      controller.abort();
      fixture.env.cleanup();
    }
  }
});

test('P0-5 GET 429 按 Retry-After 等待并继续使用原 operationId', async t => {
  const advance = pollClock(t);
  for (const scenario of ['initial_lookup', 'resume_lookup'] as const) {
    const fixture = await recipeRecoveryFixture((request, reads) => {
      if (request.method === 'POST') {
        if (scenario === 'initial_lookup') throw new AccountError(500, 'unknown_proxy_failure');
        throw new AccountError(0, 'network');
      }
      if (scenario === 'initial_lookup' && reads === 1) throw new AccountError(429, 'rate_limited', 2_000);
      if (scenario === 'resume_lookup' && reads === 1) return { state: 'delivery_uncertain' };
      if (scenario === 'resume_lookup' && reads === 2) throw new AccountError(429, 'rate_limited', 2_000);
      return recipeSuccess();
    });
    const controller = new AbortController();
    try {
      const pending = await askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
      assert.ok(pending.kind === 'server_pending' && pending.resume, scenario);
      const id = pending.operationId;
      const recovered = pending.resume(controller.signal);
      await turn();
      const beforeRetry = fixture.requests.length;
      assert.equal(beforeRetry, scenario === 'initial_lookup' ? 2 : 3, scenario);
      await advance(1_999);
      assert.equal(fixture.requests.length, beforeRetry, `${scenario} must honor Retry-After`);
      await advance(1);
      assert.equal((await recovered).kind, 'ok', scenario);
      assert.equal(fixture.requests.filter(request => request.method === 'POST').length, 1, scenario);
      assert.ok(fixture.requests.every(request => request.operationId === id), scenario);
    } finally {
      controller.abort();
      fixture.env.cleanup();
    }
  }
});

test('P1 服务端完成后连续本地写失败仍可按原 operationId 结案，重复结果保持幂等', async () => {
  for (const initialOutcome of ['authorized', 'delivery_uncertain'] as const) {
    const fixture = await recipeRecoveryFixture(() => recipeSuccess());
    let remainingFailures = initialOutcome === 'authorized' ? 2 : 1;
    const db = {
      ...fixture.env.deps.db,
      runAsync: async (sql: string, params?: Parameters<typeof fixture.env.deps.db.runAsync>[1]) => {
        if (remainingFailures > 0 && sql.startsWith('UPDATE recipe_ai_requests')) {
          remainingFailures -= 1;
          throw new Error('SQLITE_BUSY: temporary-local-result-write-failure');
        }
        return fixture.env.deps.db.runAsync(sql, params);
      },
    };
    const controller = new AbortController();
    try {
      const pending = await askRecipeAssistant({ ...fixture.deps, db }, [], '晚餐', controller.signal);
      assert.ok(pending.kind === 'server_pending' && pending.resume);
      const operationId = fixture.requests[0]!.operationId;
      assert.equal(pending.operationId, operationId);
      assert.equal(fixture.requests.filter(request => request.method === 'POST').length, 1);
      assert.equal((await rows(fixture.env)).length, 1);
      assert.equal((await rows(fixture.env))[0]?.outcome, initialOutcome);

      const recovered = await pending.resume(controller.signal);
      assert.equal(recovered.kind, 'ok');
      assert.deepEqual(fixture.requests.map(request => request.method), ['POST', 'GET']);
      assert.ok(fixture.requests.every(request => request.operationId === operationId));
      assert.equal((await rows(fixture.env)).length, 1);
      const completedAt = fixture.env.clock.t;
      const stored = await fixture.env.deps.db.getFirstAsync<{ outcome: string; finished_at: number | null }>(
        'SELECT outcome,finished_at FROM recipe_ai_requests WHERE id=?', [operationId],
      );
      assert.deepEqual({ ...stored! }, { outcome: 'succeeded', finished_at: completedAt });

      fixture.env.clock.t += 1000;
      assert.equal((await pending.resume(controller.signal)).kind, 'ok');
      assert.deepEqual(fixture.requests.map(request => request.method), ['POST', 'GET', 'GET']);
      assert.deepEqual(
        { ...(await fixture.env.deps.db.getFirstAsync('SELECT outcome,finished_at FROM recipe_ai_requests WHERE id=?', [operationId]))! },
        { outcome: 'succeeded', finished_at: completedAt },
      );
    } finally {
      controller.abort();
      fixture.env.cleanup();
    }
  }
});

test('P1 恢复不得覆盖已有其他终态，未结案时保留原 operationId 恢复入口', async () => {
  const fixture = await recipeRecoveryFixture(request => request.method === 'POST'
    ? { state: 'delivery_uncertain' }
    : recipeSuccess());
  const controller = new AbortController();
  try {
    const pending = await askRecipeAssistant(fixture.deps, [], '晚餐', controller.signal);
    assert.ok(pending.kind === 'server_pending' && pending.resume);
    const operationId = pending.operationId;
    await fixture.env.deps.db.runAsync(
      "UPDATE recipe_ai_requests SET outcome='failed',finished_at=111 WHERE id=?", [operationId],
    );
    const recovered = await pending.resume(controller.signal);
    assert.ok(recovered.kind === 'server_pending' && recovered.resume);
    assert.equal(recovered.operationId, operationId);
    assert.deepEqual(fixture.requests.map(request => request.method), ['POST', 'GET']);
    assert.deepEqual(
      { ...(await fixture.env.deps.db.getFirstAsync('SELECT outcome,finished_at FROM recipe_ai_requests WHERE id=?', [operationId]))! },
      { outcome: 'failed', finished_at: 111 },
    );
  } finally {
    controller.abort();
    fixture.env.cleanup();
  }
});

test('P0-5 POST 429 仍是未建单拒绝，不进入 GET 恢复', async t => {
  const advance = pollClock(t);
  const fixture = await recipeRecoveryFixture(() => { throw new AccountError(429, 'rate_limited', 2_000); });
  try {
    assert.deepEqual(await askRecipeAssistant(fixture.deps, [], '晚餐'), { kind: 'rate_limited' });
    await advance(2_000);
    assert.deepEqual(fixture.requests.map(request => request.method), ['POST']);
    assert.equal((await rows(fixture.env))[0]?.outcome, 'not_sent');
  } finally { fixture.env.cleanup(); }
});

test('P0-5 C 服务端明确拒绝且未建任务时不恢复也不重发', async t => {
  const advance = pollClock(t);
  const fixture = await recipeRecoveryFixture(() => { throw new AccountError(503, 'dispatch_disabled'); });
  try {
    assert.deepEqual(await askRecipeAssistant(fixture.deps, [], '晚餐'), { kind: 'service_unavailable' });
    await advance(31_000);
    assert.deepEqual(fixture.requests.map(request => request.method), ['POST']);
    assert.equal(fixture.env.calls.length, 0);
  } finally { fixture.env.cleanup(); }
});
