/**
 * 随 App 发布的离线食谱目录。数据由 scripts/import-recipes.ts 生成；这里只放类型和查询，没有 I/O。
 */
import { RECIPE_DATA } from './recipeData.generated.ts';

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

export const RECIPES: readonly Recipe[] = RECIPE_DATA;

const byId = new Map(RECIPES.map(recipe => [recipe.id, recipe]));
export const recipeById = (id: string): Recipe | undefined => byId.get(id);
export const categoryLabel = (key: RecipeCategory): string => RECIPE_CATEGORIES.find(c => c.key === key)?.label ?? '';
export const difficultyLabel = (stars: number | null): string => (stars ? `难度 ${'★'.repeat(stars)}` : '');

/** 名称搜索（不区分大小写、忽略空白）+ 类别筛选；保持目录原有顺序。 */
export function filterRecipes(query: string, category: RecipeCategory | null, recipes: readonly Recipe[] = RECIPES): Recipe[] {
  const needle = query.replace(/\s+/g, '').toLowerCase();
  return recipes.filter(recipe => (!category || recipe.category === category)
    && (!needle || recipe.name.replace(/\s+/g, '').toLowerCase().includes(needle)));
}
