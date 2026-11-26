import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cacheSize, clearCache } from '../src/application/clearCache.ts';
import { createRemoteRecipeCatalog } from '../src/infrastructure/recipes/remoteCatalog.ts';
import { makeEnv } from './helpers/nodeAdapters.ts';

test('食谱详情和封面跨实例离线可用，版本更新失败时保留旧封面，清除后重新下载', async () => {
  const env = await makeEnv();
  const { deps } = env;
  const revision = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').slice(0, 24);
  let online = true;
  let failCover = false;
  let calls = 0;
  let image = Buffer.from('synthetic webp 1');
  const row = { id: 'r01010101', name: '豆腐', category: 'vegetable_dish', difficulty: 1,
    ingredients: ['豆腐'], alcoholic: false, cover_revision: revision(image), detail_revision: 'a'.repeat(24), tutorial: '旧教程' };
  const fetcher: typeof fetch = async input => {
    calls++;
    if (String(input).includes('/cover/')) {
      return failCover ? new Response(null, { status: 500 })
        : new Response(new Uint8Array(image), { headers: { 'content-type': 'image/webp' } });
    }
    return Response.json(String(input).endsWith(row.id) ? row : { catalog_version: 'demo', recipes: [row] });
  };
  const open = () => createRemoteRecipeCatalog(deps.db, 'https://recipes.example.test', async () => online, fetcher, deps.now, deps.files);
  try {
    const first = open();
    const old = (await first.detail(row.id)).value;
    const originalCoverUri = first.cover(old);
    assert.equal(calls, 2);
    assert.match(originalCoverUri, /recipe-covers/);
    online = false;
    const reopened = open();
    const cached = await reopened.detail(row.id);
    assert.equal(cached.value.tutorial, '旧教程');
    assert.equal(reopened.cover(cached.value), originalCoverUri);
    assert.equal(calls, 2);

    online = true;
    image = Buffer.from('synthetic webp 2');
    Object.assign(row, { cover_revision: revision(image), detail_revision: 'b'.repeat(24), tutorial: '新教程' });
    await reopened.list('', null, true);
    failCover = true;
    assert.equal((await reopened.detail(row.id)).value.tutorial, '旧教程');
    failCover = false;
    const refreshed = (await reopened.detail(row.id)).value;
    assert.equal(refreshed.tutorial, '新教程');
    assert.notEqual(reopened.cover(refreshed), originalCoverUri);
    assert.equal((await deps.files.listCacheFiles!('recipe-covers')).length, 1);

    const cache = { ...deps, recipeCatalog: reopened };
    assert.ok((await cacheSize(cache)) > image.length);
    await clearCache(cache);
    assert.equal(await cacheSize(cache), 0);
    online = false;
    await assert.rejects(reopened.detail(row.id), /recipes_unavailable/);
    online = true;
    assert.equal((await reopened.detail(row.id)).value.tutorial, '新教程');
  } finally { env.cleanup(); }
});
