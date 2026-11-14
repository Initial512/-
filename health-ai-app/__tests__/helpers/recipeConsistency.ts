/** 本地审计辅助：词表只产生待核对线索，不凭词语命中认定缺料，不更改食谱。 */
import type { Recipe } from '../../src/domain/recipes/catalog.ts';
import { spanText, structureRecipe, type IngredientRow } from '../../src/domain/recipes/structure.ts';

const KEY_INGREDIENTS: readonly (readonly [string, RegExp])[] = [
  ['鸡蛋', /鸡蛋|蛋液|蛋黄|蛋清|全蛋/], ['咖喱块', /咖喱块/], ['牛奶', /牛奶|纯奶|鲜奶/], ['面粉', /面粉|低筋粉|高筋粉|中筋粉/],
  ['猪肉', /猪肉|五花肉|里脊|肉末|肉馅|肉糜/], ['牛肉', /牛肉|牛腩|牛排/], ['鸡肉', /鸡肉|鸡腿|鸡翅|鸡胸|整鸡|三黄鸡|土鸡/],
  ['鸭肉', /鸭肉|鸭腿|半只鸭|整鸭/], ['虾', /虾仁|鲜虾|大虾|基围虾|罗氏虾/], ['鱼', /鱼肉|鱼片|鱼块|鲈鱼|鲫鱼|鲤鱼|草鱼|巴沙鱼/],
  ['豆腐', /豆腐/], ['土豆', /土豆|马铃薯/], ['西红柿', /西红柿|番茄/], ['洋葱', /洋葱/], ['胡萝卜', /胡萝卜|红萝卜/],
  ['黄瓜', /黄瓜/], ['粉丝', /粉丝|粉条/], ['玉米', /玉米粒|玉米棒|甜玉米/], ['大米', /大米|米饭|剩饭|冷饭/],
];

export function scanRecipeConsistency(recipes: readonly Recipe[]) {
  const idCounts = new Map<string, number>();
  const nameCounts = new Map<string, number>();
  for (const recipe of recipes) {
    idCounts.set(recipe.id, (idCounts.get(recipe.id) ?? 0) + 1);
    nameCounts.set(recipe.name.trim(), (nameCounts.get(recipe.name.trim()) ?? 0) + 1);
  }
  return recipes.map(recipe => {
    const view = structureRecipe(recipe.tutorial, recipe.name);
    const rows = view.ingredients.filter((row): row is IngredientRow => row.kind === 'item');
    const names = rows.map(row => row.name).join('、');
    const stepText = view.steps.flatMap(step => step.kind === 'step'
      ? [spanText(step.spans), ...step.notes.map(spanText)]
      : step.kind === 'block' && 'spans' in step.block ? [spanText(step.block.spans)] : []).join('\n');
    const problems: string[] = [];
    if (!recipe.name.trim()) problems.push('empty_name');
    if (!rows.length || !recipe.ingredients.length) problems.push('empty_ingredients');
    if (rows.some(row => !row.name.trim())) problems.push('empty_ingredient_name');
    if (!view.steps.some(step => step.kind === 'step' && spanText(step.spans).trim())) problems.push('empty_steps');
    if (idCounts.get(recipe.id)! > 1) problems.push('duplicate_id');
    if (nameCounts.get(recipe.name.trim())! > 1) problems.push('duplicate_name');
    const missing = KEY_INGREDIENTS.filter(([, pattern]) => pattern.test(stepText) && !pattern.test(names)).map(([ingredient, pattern]) => ({
      ingredient, evidence: stepText.split('\n').filter(line => pattern.test(line)),
    }));
    const unused = KEY_INGREDIENTS.filter(([, pattern]) => pattern.test(names) && !pattern.test(stepText)).map(([ingredient]) => ingredient);
    const units = [
      ...rows.filter(row => /\d\s*(?:mg\b|毫克|μg|微克)/i.test(row.amount)).map(row => ({ location: 'structured', evidence: `${row.name} | ${row.amount}` })),
      ...recipe.tutorial.split('\n').filter(line => /\d\s*(?:mg\b|毫克|μg|微克)/i.test(line)).map(line => ({ location: 'tutorial', evidence: line })),
    ];
    return { id: recipe.id, name: recipe.name, problems, missing, unused, units, ingredientNames: rows.map(row => row.name) };
  });
}
