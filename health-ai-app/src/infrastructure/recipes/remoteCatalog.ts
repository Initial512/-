import { RECIPE_CATEGORIES, filterRecipes, type Recipe, type RecipeCategory } from '../../domain/recipes/catalog.ts';
import type { SqlDatabase } from '../persistence/sqlDatabase.ts';

export type CatalogRow = Omit<Recipe, 'tutorial'> & { cover_revision: string };
export type CatalogDetail = Recipe & { cover_revision: string };
type CatalogList = { catalog_version: string; recipes: CatalogRow[] };
type Cached<T> = { savedAt: number; value: T };
export type CatalogResult<T> = { value: T; cached: boolean };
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
    && typeof r.alcoholic === 'boolean' && typeof r.cover_revision === 'string' && revision.test(r.cover_revision);
}

function catalogList(value: unknown): value is CatalogList {
  const r = value as Partial<CatalogList> | null;
  return !!r && typeof r.catalog_version === 'string' && r.catalog_version.length <= 100
    && Array.isArray(r.recipes) && r.recipes.length <= 2000 && r.recipes.every(recipeRow)
    && new Set(r.recipes.map(v => v.id)).size === r.recipes.length;
}

export function createRemoteRecipeCatalog(db: SqlDatabase, base: string, online: () => Promise<boolean>, fetcher: typeof fetch = fetch, now = Date.now) {
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('食谱服务必须使用 HTTPS');
  const prefix = `recipe-cache:v1:${url.origin}:`;
  const details = new Map<string, CatalogDetail>();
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
    await db.runAsync('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      [prefix + key, JSON.stringify({ savedAt: now(), value })]).catch(() => undefined);
  }
  async function get(path: string, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) throw signal.reason;
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetcher(url.origin + '/v1/recipes' + path, { signal: controller.signal, redirect: 'error' });
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!response.ok) throw new Error(response.status === 404 ? 'recipe_not_found' : 'recipes_unavailable');
      const value = await response.json();
      if (controller.signal.aborted) throw controller.signal.reason;
      return value;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  return {
    async clearCache(): Promise<void> {
      generation++;
      details.clear();
      await db.runAsync('DELETE FROM app_settings WHERE substr(key,1,?)=?', [prefix.length, prefix]);
    },
    async list(query = '', category: RecipeCategory | null = null, force = false, signal?: AbortSignal): Promise<CatalogResult<CatalogList>> {
      if (signal?.aborted) throw signal.reason;
      const started = generation;
      query = query.trim().slice(0, 120);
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
          const value = await get(search ? '?' + search : '', signal);
          if (!catalogList(value)) throw new Error('invalid_recipe_catalog');
          if (generation === started && !query && !category) await save('list', value);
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
    async detail(id: string, force = false, signal?: AbortSignal): Promise<CatalogResult<CatalogDetail>> {
      if (signal?.aborted) throw signal.reason;
      const started = generation;
      if (!recipeId.test(id)) throw new Error('recipe_not_found');
      const validate = (v: unknown): v is CatalogDetail => recipeRow(v) && v.id === id
        && typeof (v as Partial<CatalogDetail>).tutorial === 'string';
      const cache = await read(id, validate);
      if (signal?.aborted) throw signal.reason;
      const connected = await online();
      if (signal?.aborted) throw signal.reason;
      if (connected && (force || !cache || now() - cache.savedAt >= FRESH_MS)) {
        try {
          const value = await get('/' + id, signal);
          if (!validate(value)) throw new Error('invalid_recipe_detail');
          if (generation === started) {
            details.set(id, value);
            await save(id, value);
          }
          if (signal?.aborted) throw signal.reason;
          return { value, cached: false };
        } catch (error) {
          if (signal?.aborted) throw signal.reason;
          if (!cache) throw error;
          if (generation === started) details.set(id, cache.value);
          return { value: cache.value, cached: true };
        }
      }
      if (!cache) throw new Error('recipes_unavailable');
      if (generation === started) details.set(id, cache.value);
      return { value: cache.value, cached: !connected };
    },
    peek: (id: string) => details.get(id),
    cover: (row: CatalogRow) => `${url.origin}/v1/recipes/${row.id}/cover/${row.cover_revision}`,
  };
}
export type RemoteRecipeCatalog = ReturnType<typeof createRemoteRecipeCatalog>;
