import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { RECIPES, RECIPE_CATEGORIES, filterRecipes, recipeById } from '../src/domain/recipes/catalog.ts';
import { parseInline, parseTutorial } from '../src/domain/recipes/tutorial.ts';
import { cleanTutorial } from '../scripts/import-recipes.ts';

const root = new URL('..', import.meta.url);
const text = (blocks: ReturnType<typeof parseTutorial>) => blocks.map(b => ('spans' in b ? b.spans.map(s => s.text).join('') : '')).join('\n');

test('321 份食谱全部导入，标识稳定且唯一，类别齐全，示例模板和无教程的图片不在其中', () => {
  assert.equal(RECIPES.length, 321);
  assert.equal(new Set(RECIPES.map(r => r.id)).size, 321);
  assert.ok(RECIPES.every(r => /^r[0-9a-f]{8}$/.test(r.id)));
  const counts = Object.fromEntries(RECIPE_CATEGORIES.map(c => [c.key, RECIPES.filter(r => r.category === c.key).length]));
  assert.deepEqual(counts, { meat_dish: 97, vegetable_dish: 54, aquatic: 24, staple: 47, breakfast: 22, soup: 20, dessert: 17, drink: 21, condiment: 9, 'semi-finished': 10 });
  for (const name of ['示例菜', '肉末茄子']) assert.equal(RECIPES.some(r => r.name === name), false);
  assert.equal(recipeById('r0b90403d')?.name, '乡村啤酒鸭');
});

test('每份食谱都有随包封面，封面表与目录一一对应', () => {
  const files = readdirSync(new URL('assets/recipes/', root)).filter(f => f.endsWith('.webp'));
  assert.equal(files.length, 321);
  const covers = readFileSync(new URL('src/features/recipes/recipeCovers.generated.ts', root), 'utf8');
  for (const recipe of RECIPES) {
    assert.ok(existsSync(new URL(`assets/recipes/${recipe.id}.webp`, root)), recipe.name);
    assert.ok(covers.includes(`${recipe.id}: require('../../../assets/recipes/${recipe.id}.webp')`), recipe.name);
  }
});

test('封面已去掉纯色底：每张都是带透明通道的 webp（VP8X 头的 alpha 标志位）', () => {
  for (const recipe of RECIPES) {
    const head = readFileSync(new URL(`assets/recipes/${recipe.id}.webp`, root)).subarray(0, 21);
    assert.equal(head.subarray(0, 4).toString(), 'RIFF', recipe.name);
    assert.equal(head.subarray(12, 16).toString(), 'VP8X', recipe.name);
    assert.ok((head[20]! & 0x10) !== 0, recipe.name);
  }
});

test('清理后的教程不含外链、插图、注释或流程图，保留原料、步骤和表格', () => {
  for (const recipe of RECIPES) {
    assert.doesNotMatch(recipe.tutorial, /https?:|www\.|!\[|\]\(|<!--|mermaid/, recipe.name);
    const blocks = parseTutorial(recipe.tutorial);
    const headings = blocks.filter(b => b.type === 'heading').map(b => text([b]));
    assert.ok(headings.includes('必备原料和工具') && headings.includes('操作'), recipe.name);
    assert.ok(blocks.filter(b => b.type === 'item').length >= 3, recipe.name);
    assert.ok(recipe.ingredients.length > 0, recipe.name);
  }
  const bread = parseTutorial(RECIPES.find(r => r.name === '基础牛奶面包')!.tutorial).find(b => b.type === 'table');
  assert.deepEqual(bread?.type === 'table' && bread.rows.slice(0, 2), [['体积 /cup', '原料', '质量 /g'], ['1', '黄油', '227']]);
  // 步骤里的外链只去网址，文字保留。
  assert.match(RECIPES.find(r => r.name === '蒜蓉空心菜')!.tutorial, /热锅凉油法/);
  assert.match(RECIPES.find(r => r.name === '炒年糕')!.tutorial, /制作炒蛋，见西红柿炒蛋。/);
});

test('导入清理规则：独立参考链接整行删除，正文链接留文字，插图及其说明、空小节一并去掉', () => {
  const cleaned = cleanTutorial([
    '# 测试菜的做法', '', '![成品](https://example.com/a.jpg)', '> 上图是网图', '', '<!-- 注释 -->', '## 操作', '',
    '- 倒油（[热锅凉油](https://example.com/tip)）', '- 见[糖色](../../condiment/糖色.md)', '', '## 附加内容', '',
    '- 参考资料：[某视频 [官方]](https://example.com/v)', '- **参考资料**：', '  - [版本一](https://example.com/1)', '',
  ].join('\n'));
  assert.equal(cleaned, '# 测试菜的做法\n\n## 操作\n\n- 倒油（热锅凉油）\n- 见糖色\n');
});

test('教程解析：层级列表、续行、行内样式；名称搜索与类别筛选', () => {
  const blocks = parseTutorial('## 操作\n\n1. 第一步\n  * 子项 **重点**\n    续行\n-漏空格\n\n> 提示\n\n```text\n代码\n```\n');
  assert.deepEqual(blocks.map(b => b.type), ['heading', 'item', 'item', 'item', 'quote', 'code']);
  assert.deepEqual(blocks[1], { type: 'item', depth: 0, marker: '1.', spans: [{ text: '第一步' }] });
  assert.deepEqual(blocks[2], { type: 'item', depth: 1, marker: '•', spans: [{ text: '子项 ' }, { text: '重点', style: 'bold' }, { text: '\n' }, { text: '续行' }] });
  assert.deepEqual(parseInline('意面~~热干面~~和*变软*'), [{ text: '意面' }, { text: '热干面', style: 'strike' }, { text: '和' }, { text: '变软', style: 'em' }]);

  assert.deepEqual(filterRecipes('mojito', null).map(r => r.name), ['Mojito莫吉托']);
  assert.ok(filterRecipes('鸡', 'meat_dish').every(r => r.category === 'meat_dish' && r.name.includes('鸡')));
  assert.equal(filterRecipes('', 'drink').length, 21);
  assert.equal(filterRecipes('不存在的菜', null).length, 0);
});
