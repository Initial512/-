import { RECIPE_CATEGORIES, filterRecipes, normalizeRecipeCategory, type Recipe, type RecipeCategory } from '../../domain/recipes/catalog.ts';
import type { FileOps } from '../photos/photoStore.ts';
import { createDatabaseScope, type SqlDatabaseSource } from '../persistence/sqlDatabase.ts';

export type CatalogRow = Omit<Recipe, 'tutorial'> & { cover_revision: string; detail_revision?: string };
export type CatalogDetail = Recipe & { cover_revision: string; detail_revision?: string };
type CatalogList = { catalog_version: string; recipes: CatalogRow[] };
type Cached<T> = { savedAt: number; value: T };
export type CatalogResult<T> = { value: T; cached: boolean };
const COVER_DIR = 'recipe-covers';
const MAX_COVER_BYTES = 2 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;
const MAX_CACHED_DETAILS = 128;

async function boundedBody(response: Response, limit: number): Promise<Uint8Array> {
  const announced = Number(response.headers.get('content-length'));
  if (announced > limit) throw new Error('recipe_resource_too_large');
  const reader = response.body?.getReader();
  if (!reader) {
    if (announced <= 0) throw new Error('recipe_resource_length_missing');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > limit) throw new Error('recipe_resource_too_large');
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error('recipe_resource_too_large');
      chunks.push(chunk.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}
const CACHE_PREFIX = 'recipe-cache:v1:';
const FRESH_MS = 5 * 60 * 1000;
const categories = new Set(RECIPE_CATEGORIES.map(entry => entry.key));
const recipeId = /^r[a-f0-9]{8}$/;
const revision = /^[a-f0-9]{24}$/;

function recipeRow(value: unknown): value is CatalogRow {
  const r = value as Partial<CatalogRow> | null;
  return !!r && typeof r.id === 'string' && recipeId.test(r.id)
    && typeof r.name === 'string' && r.name.length <= 240 && !!r.name.trim()
    && categories.has(r.category as RecipeCategory)
    && (r.difficulty === null || (Number.isInteger(r.difficulty) && r.difficulty! >= 1 && r.difficulty! <= 5))
    && Array.isArray(r.ingredients) && r.ingredients.every(v => typeof v === 'string')
    && typeof r.alcoholic === 'boolean' && typeof r.cover_revision === 'string' && revision.test(r.cover_revision)
    && (r.detail_revision === undefined || (typeof r.detail_revision === 'string' && revision.test(r.detail_revision)));
}

function catalogList(value: unknown): value is CatalogList {
  const r = value as Partial<CatalogList> | null;
  return !!r && typeof r.catalog_version === 'string' && r.catalog_version.length <= 100
    && Array.isArray(r.recipes) && r.recipes.length <= 2000 && r.recipes.every(recipeRow)
    && new Set(r.recipes.map(v => v.id)).size === r.recipes.length;
}

export function createRemoteRecipeCatalog(rawDb: SqlDatabaseSource, base: string, online: () => Promise<boolean>, fetcher: typeof fetch = fetch, now = Date.now, files?: FileOps) {
  const db = createDatabaseScope(rawDb);
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('食谱服务必须使用 HTTPS');
  const prefix = `${CACHE_PREFIX}${url.origin}:`;
  const details = new Map<string, CatalogDetail>();
  const latest = new Map<string, CatalogRow>();
  const covers = new Set<string>();
  const downloads = new Set<AbortController>();
  let writing = Promise.resolve();
  const coverPath = (row: CatalogRow) => `${COVER_DIR}/${row.id}-${row.cover_revision}.webp`;
  const coverEndpoint = (row: CatalogRow) => `/${row.id}/cover/${row.cover_revision}`;
  const validCoverPath = /^recipe-covers\/r[a-f0-9]{8}-[a-f0-9]{24}\.webp(?:\.[a-f0-9-]{36}\.part)?$/;
  const versionChanged = (a: CatalogRow, b: CatalogRow) => a.cover_revision !== b.cover_revision
    || (!!b.detail_revision && a.detail_revision !== b.detail_revision);
  let generation = 0;
  async function read<T>(key: string, validate: (v: unknown) => v is T): Promise<Cached<T> | null> {
    try {
      const cached = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', [prefix + key]);
      if (!cached) return null;
      const item = JSON.parse(cached.value) as Cached<T>;
      return Number.isSafeInteger(item.savedAt) && validate(item.value) ? item : null;
    } catch { return null; }
  }
  async function save<T>(key: string, value: T) {
    return db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      [prefix + key, JSON.stringify({ savedAt: now(), value })]).then(() => true, () => false);
  }
  async function get<T>(path: string, decode: (response: Response) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) throw signal.reason;
    const controller = new AbortController();
    downloads.add(controller);
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetcher(url.origin + '/v1/recipes' + path, { signal: controller.signal, redirect: 'error' });
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!response.ok) throw new Error(response.status === 404 ? 'recipe_not_found' : 'recipes_unavailable');
      const value = await decode(response);
      if (controller.signal.aborted) throw controller.signal.reason;
      return value;
    } finally {
      downloads.delete(controller);
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  const readJson = async (response: Response): Promise<unknown> => JSON.parse(new TextDecoder().decode(await boundedBody(response, MAX_JSON_BYTES)));
  const assetPaths = async () => (await files?.listCacheFiles?.(COVER_DIR) ?? []).filter(path => validCoverPath.test(path));
  async function prune(allowed?: ReadonlySet<string>) {
    const entries = await db.getAllAsync<{ key: string; bytes: number; revision: string | null }>(
      `SELECT key,length(CAST(value AS BLOB)) AS bytes,
        CASE WHEN json_valid(value) THEN json_extract(value,'$.value.cover_revision') END AS revision
        FROM app_settings WHERE substr(key,1,?)=?
        ORDER BY CASE WHEN json_valid(value) THEN json_extract(value,'$.savedAt') END DESC,key`,
      [prefix.length, prefix]);
    let size = entries.find(row => row.key === prefix + 'list')?.bytes ?? 0;
    const retained = new Set<string>();
    const paths = await assetPaths();
    const physical = new Set(paths);
    let kept = 0;
    for (const entry of entries) {
      const id = entry.key.slice(prefix.length);
      if (id === 'list') continue;
      const path = recipeId.test(id) && entry.revision && revision.test(entry.revision)
        ? `${COVER_DIR}/${id}-${entry.revision}.webp` : null;
      const coverSize = path && physical.has(path) ? await files!.size(path) : 0;
      if ((allowed && !allowed.has(id)) || kept >= MAX_CACHED_DETAILS
          || size + entry.bytes + coverSize > MAX_CACHE_BYTES || !path) {
        await db.runAsync('DELETE FROM app_settings WHERE key=?', [entry.key]);
        details.delete(id);
        continue;
      }
      kept++;
      size += entry.bytes + coverSize;
      retained.add(path);
    }
    for (const path of paths) {
      if (retained.has(path)) continue;
      await files!.remove(path);
      covers.delete(path);
    }
  }

  const cachedCover = async (row: CatalogRow, started: number) => {
    const path = coverPath(row);
    if (files && await files.exists(path)
      && await files.sha256(path).then(hash => hash.startsWith(row.cover_revision), () => false) && generation === started) {
      covers.add(path);
      return true;
    }
    covers.delete(path);
    return false;
  };
  function persist(work: () => Promise<void>, started: number) {
    const write = writing.then(async () => {
      if (generation === started) await work();
    });
    writing = write.catch(() => undefined);
    return write;
  }
  let clearing: Promise<void> | undefined;
  return {
    async cacheBytes(): Promise<number> {
      const row = await db.getFirstAsync<{ bytes: number }>(
        'SELECT COALESCE(SUM(length(CAST(value AS BLOB))),0) AS bytes FROM app_settings WHERE substr(key,1,?)=?',
        [CACHE_PREFIX.length, CACHE_PREFIX]);
      const sizes = await Promise.all((await assetPaths()).map(path => files!.size(path)));
      return sizes.reduce((total, size) => total + size, row?.bytes ?? 0);
    },
    clearCache(): Promise<void> {
      if (clearing) return clearing;
      generation++;
      for (const download of downloads) download.abort();
      details.clear();
      latest.clear();
      covers.clear();
      clearing = (async () => {
        await writing;
        await db.runAsync('DELETE FROM app_settings WHERE substr(key,1,?)=?', [CACHE_PREFIX.length, CACHE_PREFIX]);
        for (const path of await assetPaths()) await files!.remove(path);
      })().finally(() => { clearing = undefined; });
      return clearing;
    },
    async list(query = '', category: RecipeCategory | null = null, force = false, signal?: AbortSignal): Promise<CatalogResult<CatalogList>> {
      if (signal?.aborted) throw signal.reason;
      if (clearing) await clearing;
      const started = generation;
      for (const path of await assetPaths()) if (generation === started) covers.add(path);
      query = query.trim().slice(0, 120);
      category = normalizeRecipeCategory(category);
      const cache = await read('list', catalogList);
      if (signal?.aborted) throw signal.reason;
      const connected = await online();
      if (signal?.aborted) throw signal.reason;
      if (connected && (force || !cache || now() - cache.savedAt >= FRESH_MS)) {
        try {
          const params = new URLSearchParams();
          if (query) params.set('q', query);
          if (category) params.set('category', category);
          const search = params.toString();
          const value = await get(search ? '?' + search : '', readJson, signal);
          if (!catalogList(value)) throw new Error('invalid_recipe_catalog');
          if (generation === started) {
            if (!query && !category) latest.clear();
            for (const row of value.recipes) latest.set(row.id, row);
            if (!query && !category) await persist(async () => {
              if (await save('list', value)) await prune(new Set(value.recipes.map(row => row.id)));
            }, started);
          }
          if (signal?.aborted) throw signal.reason;
          return { value, cached: false };
        } catch (error) {
          if (signal?.aborted) throw signal.reason;
          if (!cache) throw error;
          return { cached: true, value: { ...cache.value, recipes: filterRecipes(query, category, cache.value.recipes) } };
        }
      }
      if (!cache) throw new Error('recipes_unavailable');
      return { cached: !connected, value: { ...cache.value, recipes: filterRecipes(query, category, cache.value.recipes) } };
    },
    async detail(id: string, force = false, signal?: AbortSignal, onCached?: (result: CatalogResult<CatalogDetail>) => void): Promise<CatalogResult<CatalogDetail>> {
      if (signal?.aborted) throw signal.reason;
      if (clearing) await clearing;
      const started = generation;
      if (!recipeId.test(id)) throw new Error('recipe_not_found');
      const validate = (v: unknown): v is CatalogDetail => recipeRow(v) && v.id === id
        && typeof (v as Partial<CatalogDetail>).tutorial === 'string';
      const cache = await read(id, validate);
      const hasCover = cache ? await cachedCover(cache.value, started) : false;
      if (signal?.aborted) throw signal.reason;
      if (cache && generation === started) {
        details.set(id, cache.value);
        onCached?.({ value: cache.value, cached: true });
      }
      const connected = await online();
      if (signal?.aborted) throw signal.reason;
      const expected = latest.get(id);
      const refresh = force || !cache || now() - cache.savedAt >= FRESH_MS || (expected && versionChanged(cache.value, expected));
      if (connected && (refresh || (files?.writeVerifiedAsset && !hasCover))) {
        try {
          const value = refresh ? await get('/' + id, readJson, signal) : cache!.value;
          if (!validate(value)) throw new Error('invalid_recipe_detail');
          const path = coverPath(value);
          if (files?.writeVerifiedAsset && !(hasCover && cache && coverPath(cache.value) === path) && !await cachedCover(value, started)) {
            try {
              const image = await get(coverEndpoint(value), async response => {
                const size = Number(response.headers.get('content-length'));
                if (size > MAX_COVER_BYTES || !response.headers.get('content-type')?.startsWith('image/webp')) throw new Error('invalid_recipe_cover');
                const bytes = await boundedBody(response, MAX_COVER_BYTES);
                if (!bytes.length) throw new Error('invalid_recipe_cover');
                return bytes;
              }, signal);
              await persist(async () => {
                if (await cachedCover(value, started)) return;
                if (await files.exists(path)) await files.remove(path);
                await files.writeVerifiedAsset!(path, image, image.length, value.cover_revision);
              }, started);
              if (generation === started) covers.add(path);
            } catch (error) {
              if (signal?.aborted) throw signal.reason;
              if (cache && hasCover && versionChanged(cache.value, value)) throw error;
            }
          }
          if (generation === started) {
            details.set(id, value);
            if (refresh) await persist(async () => {
              if (!await save(id, value)) return;
              await prune();
            }, started);
          }
          return { value, cached: false };
        } catch (error) {
          if (signal?.aborted) throw signal.reason;
          if (error instanceof Error && error.message === 'recipe_not_found') {
            await persist(async () => {
              await db.runAsync('DELETE FROM app_settings WHERE key=?', [prefix + id]);
              details.delete(id);
              latest.delete(id);
              await prune();
            }, started);
            throw error;
          }
          if (!cache) throw error;
          return { value: cache.value, cached: true };
        }
      }
      if (!cache) throw new Error('recipes_unavailable');
      return { value: cache.value, cached: !connected };
    },
    peek: (id: string) => details.get(id),
    cover: (row: CatalogRow) => files && covers.has(coverPath(row)) ? files.toUri(coverPath(row))
      : url.origin + '/v1/recipes' + coverEndpoint(row),
  };
}
export type RemoteRecipeCatalog = ReturnType<typeof createRemoteRecipeCatalog>;
