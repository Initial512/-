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
    assert.match(requests[1]!, /category=vegetable_dish/);
    const detail = await library.detail(first.id);
    assert.equal(detail.value.tutorial, first.tutorial);
    assert.equal(library.cover(detail.value), origin + '/v1/recipes/' + first.id + '/cover/' + first.cover_revision);
    failed = true;
    assert.equal((await library.list('豆腐', 'vegetable_dish')).cached, true);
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
