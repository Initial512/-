import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askRecipeAssistant } from '../src/application/recipeAssistant.ts';
import { createRemoteRecipeCatalog } from '../src/infrastructure/recipes/remoteCatalog.ts';
import { makeEnv } from './helpers/nodeAdapters.ts';

const first = { id: 'r0b90403d', name: '乡村啤酒鸭', category: 'meat_dish', difficulty: 4,
  ingredients: ['鸭肉'], alcoholic: false, cover_revision: 'a'.repeat(24), tutorial: '## 用料\n鸭肉 450g' };
const second = { ...first, id: 'r01010101', name: '清蒸豆腐', category: 'vegetable_dish', tutorial: '豆腐 200g' };
const origin = 'https://recipes.example.com';

test('Remote catalog validates responses, uses server filters, and reopens warmed SQLite data offline', async () => {
  const env = await makeEnv();
  try {
    let online = true;
    let failed = false;
    const requests: string[] = [];
    const get: typeof fetch = async input => {
      const url = new URL(String(input));
      requests.push(url.pathname + url.search);
      if (failed) throw new TypeError('network error');
      if (url.pathname.endsWith(first.id)) return Response.json(first);
      return Response.json({ catalog_version: 'release-1', recipes: url.search ? [second] : [first, second] });
    };
    const source = () => createRemoteRecipeCatalog(env.deps.db, origin, async () => online, get);
    let library = source();
    assert.equal((await library.list()).value.recipes.length, 2);
    assert.equal((await library.list('豆腐', 'vegetable_dish')).value.recipes[0]?.id, second.id);
    assert.equal(requests.length, 1);
    assert.equal((await library.list('豆腐', 'vegetable_dish', true)).value.recipes[0]?.id, second.id);
    assert.match(requests[1]!, /category=vegetable_dish/);
    const detail = await library.detail(first.id);
    assert.equal(detail.value.tutorial, first.tutorial);
    assert.equal(library.cover(detail.value), origin + '/v1/recipes/' + first.id + '/cover/' + first.cover_revision);
    failed = true;
    assert.equal((await library.list('豆腐', 'vegetable_dish', true)).cached, true);
    online = false;
    library = source();
    assert.equal((await library.list()).cached, true);
    assert.equal((await library.detail(first.id)).value.tutorial, first.tutorial);
    await assert.rejects(() => library.detail(second.id), /recipes_unavailable/);
    const cold = createRemoteRecipeCatalog(env.deps.db, 'https://new-recipes.example.com', async () => false, get);
    await assert.rejects(() => cold.list(), /recipes_unavailable/);
    assert.equal(requests.length, 4);
  } finally { env.cleanup(); }
});

test('Remote catalog aborts the actual request without parsing a stale response or using cache fallback', async () => {
  const env = await makeEnv();
  try {
    let pending = false;
    let requests = 0;
    let parsed = 0;
    let requestSignal: AbortSignal | null | undefined;
    let start!: () => void;
    let release!: (response: Response) => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    const late = new Promise<Response>(resolve => { release = resolve; });
    const get: typeof fetch = async (_input, init) => {
      requests++;
      if (!pending) return Response.json({ catalog_version: 'release-1', recipes: [first, second] });
      requestSignal = init?.signal;
      start();
      return late;
    };
    const library = createRemoteRecipeCatalog(env.deps.db, origin, async () => true, get);
    await library.list();
    pending = true;
    const controller = new AbortController();
    const request = library.list('', null, true, controller.signal);
    await started;
    controller.abort();
    assert.equal(requestSignal?.aborted, true);
    release({ ok: true, json: async () => { parsed++; return { catalog_version: 'stale', recipes: [first] }; } } as Response);
    await assert.rejects(request, error => {
      assert.equal(error, controller.signal.reason);
      return true;
    });
    assert.equal(parsed, 0);

    const detailController = new AbortController();
    detailController.abort();
    await assert.rejects(library.detail(first.id, false, detailController.signal), error => {
      assert.equal(error, detailController.signal.reason);
      return true;
    });
    assert.equal(requests, 2);
  } finally { env.cleanup(); }
});

test('Remote catalog filters a fresh complete cache without requests but forces and expires online', async () => {
  const env = await makeEnv();
  try {
    let time = 1000;
    const requests: string[] = [];
    const get: typeof fetch = async input => {
      const url = new URL(String(input));
      requests.push(url.pathname + url.search);
      return Response.json({ catalog_version: 'release-1', recipes: url.search ? [second] : [first, second] });
    };
    const library = createRemoteRecipeCatalog(env.deps.db, origin, async () => true, get, () => time);
    await library.list();
    const local = await library.list('豆腐', 'vegetable_dish');
    assert.deepEqual(local.value.recipes.map(recipe => recipe.id), [second.id]);
    assert.equal(local.cached, false);
    assert.equal(requests.length, 1);

    await library.list('豆腐', 'vegetable_dish', true);
    assert.equal(requests.length, 2);
    assert.match(requests[1]!, /q=/);
    assert.match(requests[1]!, /category=vegetable_dish/);
    time += 5 * 60 * 1000;
    await library.list('豆腐', 'vegetable_dish');
    assert.equal(requests.length, 3);
    assert.match(requests[2]!, /category=vegetable_dish/);
  } finally { env.cleanup(); }
});

test('Remote catalog filters its complete cache when an expired online request fails', async () => {
  const env = await makeEnv();
  try {
    let time = 1000;
    let failed = false;
    let requests = 0;
    const get: typeof fetch = async () => {
      requests++;
      if (failed) throw new TypeError('network error');
      return Response.json({ catalog_version: 'release-1', recipes: [first, second] });
    };
    const library = createRemoteRecipeCatalog(env.deps.db, origin, async () => true, get, () => time);
    await library.list();
    failed = true;
    time += 5 * 60 * 1000;
    const fallback = await library.list('豆腐', 'vegetable_dish');
    assert.equal(fallback.cached, true);
    assert.deepEqual(fallback.value.recipes.map(recipe => recipe.id), [second.id]);
    assert.equal(requests, 2);
  } finally { env.cleanup(); }
});

test('Managed AI recipe uses the HK-style queue and validates picks against the remote catalog without a personal key', async () => {
  const env = await makeEnv();
  try {
    const catalog = createRemoteRecipeCatalog(env.deps.db, origin, async () => true, async input => {
      return Response.json(String(input).endsWith(first.id) ? first : { catalog_version: 'release-1', recipes: [first] });
    });
    const submitted: string[] = [];
    const polled: string[] = [];
    const result = await askRecipeAssistant({ ...env.deps, isOnline: async () => true, recipeCatalog: catalog, visionGateway: {
      identity: () => 'account',
      hashJpeg: async () => '',
      submit: async () => { throw new Error('Vision not expected'); },
      recommend: async (id, q, history, version) => {
        assert.equal(q, '晚餐'); assert.deepEqual(history, []); assert.equal(version, 'release-1');
        submitted.push(id); return { state: 'queued' };
      },
      lookup: async id => {
        polled.push(id);
        return { state: 'succeeded', result: { ok: true, httpStatus: 200, content: JSON.stringify({
          reply: '试试这道菜', recommendations: [{ id: first.id, reason: '家常做法' }],
        }), model: 'mock', finishReason: 'stop', latencyMs: 0, usage: null } };
      },
    } }, [], '晚餐');
    assert.deepEqual(result, { kind: 'ok', answer: { reply: '试试这道菜', picks: [{ id: first.id, reason: '家常做法' }] } });
    assert.equal(submitted.length, 1);
    assert.deepEqual(polled, submitted);
    assert.equal(env.calls.length, 0);
  } finally { env.cleanup(); }
});
