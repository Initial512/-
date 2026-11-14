import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { RECIPES, filterRecipes, recipeById } from '../src/domain/recipes/catalog.ts';
import { spanText, structureRecipe } from '../src/domain/recipes/structure.ts';
import { RECIPE_SYSTEM_PROMPT } from '../src/infrastructure/deepseek/recipeRequest.ts';

const recipeId = 'r3a35d601';

test('B-03 农家一碗香目录、结构化用料和操作均包含鸡蛋，不伪造用量', () => {
  const recipe = recipeById(recipeId)!;
  const view = structureRecipe(recipe.tutorial, recipe.name);
  assert.ok(view.steps.some(step => step.kind === 'step' && /鸡蛋|蛋液/.test(spanText(step.spans))));
  assert.deepEqual(view.ingredients.find(row => row.kind === 'item' && row.name === '鸡蛋'), {
    kind: 'item', name: '鸡蛋', amount: '原文未注明用量', optional: false, depth: 0,
  });
  assert.ok(recipe.ingredients.includes('鸡蛋'));
});

test('B-03 搜索与详情使用同一修正目录，ID、分类、数量和封面关联不变', () => {
  const recipe = recipeById(recipeId)!;
  assert.equal(recipe.name, '农家一碗香');
  assert.equal(recipe.category, 'meat_dish');
  assert.equal(RECIPES.length, 321);
  assert.equal(filterRecipes('农家一碗香', null)[0], recipe);
  assert.equal(filterRecipes('农家一碗香', null)[0]?.ingredients.includes('鸡蛋'), true);
  const covers = readFileSync(new URL('../src/features/recipes/recipeCovers.generated.ts', import.meta.url), 'utf8');
  assert.ok(covers.includes(`${recipeId}: require('../../../assets/recipes/${recipeId}.webp')`));
});

test('B-03 AI 食谱摘要包含修正后的鸡蛋，不改请求或生成营养数据', () => {
  const line = RECIPE_SYSTEM_PROMPT.split('\n').find(line => line.startsWith(`${recipeId}|`))!;
  assert.ok(line.split('|').at(-1)?.split('、').includes('鸡蛋'), line);
  assert.doesNotMatch(line, /原文未注明|kcal|蛋白质/);
});

for (const [name, ingredient, amount, optional] of [
  ['炒意大利面', '番茄酱或黑胡椒酱', '番茄酱 10g，另一种未注明', false],
  ['巴基斯坦牛肉咖喱', '牛肉', '1kg', false],
  ['糖醋鲤鱼', '鸡蛋', '1 个', false],
  ['糖醋鲤鱼', '面粉', '100g', false],
  ['中式馅饼', '胡萝卜', '原文未注明用量', true],
  ['炒年糕', '鸡蛋', '原文未注明用量', true],
  ['炒年糕', '青菜', '原文未注明用量', true],
  ['日式咖喱饭', '咖喱块', '115g', false],
  ['日式肥牛丼饭', '味淋或料酒', '40g 或 30g', false],
  ['鲣鱼海苔玉米饭', '东北米', '原文未注明用量', false],
  ['柱候牛腩', '土豆', '原文未注明用量', true],
  ['白灼菜心', '洋葱', '原文未注明用量', true],
] as const) {
  test(`B-03 核对原文补缺：${name}/${ingredient}`, () => {
    const recipe = RECIPES.find(recipe => recipe.name === name)!;
    const view = structureRecipe(recipe.tutorial, recipe.name);
    assert.deepEqual(view.ingredients.find(row => row.kind === 'item' && row.name === ingredient), {
      kind: 'item', name: ingredient, amount, optional, depth: 0,
    });
    assert.ok(recipe.ingredients.includes(ingredient));
  });
}

test('B-03 油醋爆蛋不再使用错置的咖喱计算清单，不沿用不可靠的份量', () => {
  const recipe = RECIPES.find(recipe => recipe.name === '油醋爆蛋')!;
  const view = structureRecipe(recipe.tutorial, recipe.name);
  assert.equal(view.servings, null);
  assert.equal(view.ingredients.some(row => row.kind === 'item' && /咖喱|土豆/.test(row.name)), false);
  assert.ok(view.ingredients.some(row => row.kind === 'item' && row.name === '鸡蛋' && row.amount === '原文未注明用量'));
});

test('B-03 糖醋鲤鱼区分挂糊和料汁用量，不把淀粉 10g 当作全部淀粉', () => {
  const recipe = RECIPES.find(recipe => recipe.name === '糖醋鲤鱼')!;
  const view = structureRecipe(recipe.tutorial, recipe.name);
  assert.deepEqual(view.ingredients.flatMap(row => row.kind === 'item' && row.name === '淀粉' ? [row.amount] : []), ['200g', '10g']);
});

test('B-03 全目录身份与教程保持原样，仅人工确认的目录原料允许补缺', async () => {
  const { RECIPE_DATA } = await import('../src/domain/recipes/recipeData.generated.ts');
  const { scanRecipeConsistency } = await import('./helpers/recipeConsistency.ts');
  const allowed = new Set(['农家一碗香', '柱候牛腩', '白灼菜心', '糖醋鲤鱼', '日式肥牛丼饭', '炒年糕', '炒意大利面', '鲣鱼海苔玉米饭']);
  assert.equal(RECIPES.length, RECIPE_DATA.length);
  for (const [index, raw] of RECIPE_DATA.entries()) {
    const actual = RECIPES[index]!;
    const { ingredients: rawIngredients, ...rawMetadata } = raw;
    const { ingredients, ...metadata } = actual;
    assert.deepEqual(metadata, rawMetadata, raw.id);
    if (!allowed.has(raw.name)) assert.deepEqual(ingredients, rawIngredients, raw.name);
  }
  const beforeScan = JSON.stringify(RECIPES);
  const scan = scanRecipeConsistency(RECIPES);
  assert.equal(scan.length, 321);
  assert.deepEqual(scan.flatMap(row => row.problems), []);
  assert.equal(JSON.stringify(RECIPES), beforeScan, '扫描不能修改目录');
});
