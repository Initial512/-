/**
 * 随 App 发布的离线食谱目录。数据由 scripts/import-recipes.ts 生成；这里只放类型和查询，没有 I/O。
 */
import { RECIPE_DATA } from './recipeData.generated.ts';
import { RECIPE_OVERRIDES } from './overrides.ts';

export type RecipeCategory = 'meat_dish' | 'vegetable_dish' | 'aquatic' | 'staple' | 'breakfast' | 'soup' | 'dessert' | 'drink' | 'condiment' | 'semi-finished';

export interface Recipe {
  /** 稳定标识：由「类别/菜名」算出，重新导入不会变。封面资源与 AI 推荐都用它。 */
  id: string;
  name: string;
  category: RecipeCategory;
  /** 原文「预估烹饪难度」的星数，1–5。 */
  difficulty: number | null;
  /** 「必备原料和工具」里的条目，供搜索和 AI 推荐使用。 */
  ingredients: readonly string[];
  /** 含酒精的饮品。 */
  alcoholic: boolean;
  /** 清理后的教程正文（Markdown 子集，见 tutorial.ts）。 */
  tutorial: string;
}

export const RECIPE_CATEGORIES: readonly { key: RecipeCategory; label: string }[] = [
  { key: 'meat_dish', label: '荤菜' }, { key: 'vegetable_dish', label: '素菜' }, { key: 'aquatic', label: '水产' },
  { key: 'staple', label: '主食' }, { key: 'breakfast', label: '早餐' }, { key: 'soup', label: '汤与粥' },
  { key: 'dessert', label: '甜品' }, { key: 'drink', label: '饮品' }, { key: 'condiment', label: '酱料' },
  { key: 'semi-finished', label: '半成品' },
];

/** 仅将人工确认的漏项同步给目录/AI 摘要；保留原前两项主料，新增项进入既有前五项摘要。 */
export const RECIPES: readonly Recipe[] = RECIPE_DATA.map(recipe => {
  const additions = RECIPE_OVERRIDES[recipe.name]?.ingredientAdditions?.map(item => item.name) ?? [];
  const missing = additions.filter(name => !recipe.ingredients.includes(name));
  return missing.length ? { ...recipe, ingredients: [...recipe.ingredients.slice(0, 2), ...missing, ...recipe.ingredients.slice(2)] } : recipe;
});

const CATEGORY_KEYS = new Set<string>(RECIPE_CATEGORIES.map(c => c.key));
export const normalizeRecipeCategory = (value: unknown): RecipeCategory | null =>
  typeof value === 'string' && CATEGORY_KEYS.has(value) ? (value as RecipeCategory) : null;

const byId = new Map(RECIPES.map(recipe => [recipe.id, recipe]));
export const recipeById = (id: string): Recipe | undefined => byId.get(id);
export const categoryLabel = (key: RecipeCategory): string => RECIPE_CATEGORIES.find(c => c.key === key)?.label ?? '';

/** 名称搜索（不区分大小写、忽略空白）+ 类别筛选；保持目录原有顺序。 */
export function filterRecipes(query: string, category: RecipeCategory | null): Recipe[];
export function filterRecipes<T extends Pick<Recipe, 'category' | 'name'>>(query: string, category: RecipeCategory | null, recipes: readonly T[]): T[];
export function filterRecipes(query: string, category: RecipeCategory | null, recipes: readonly Pick<Recipe, 'category' | 'name'>[] = RECIPES) {
  const validCategory = normalizeRecipeCategory(category);
  const needle = query.replace(/\s+/g, '').toLowerCase();
  return recipes.filter(recipe => (!validCategory || recipe.category === validCategory)
    && (!needle || recipe.name.replace(/\s+/g, '').toLowerCase().includes(needle)));
}
