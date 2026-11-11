import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RECIPES } from '../src/domain/recipes/catalog.ts';
import { spanText, splitIngredient, structureRecipe, type StructuredRecipe } from '../src/domain/recipes/structure.ts';
import { parseTutorial, type TutorialBlock } from '../src/domain/recipes/tutorial.ts';

const norm = (text: string) => text.replace(/[\s：:=＝]/g, '').toLowerCase();
const blockText = (block: TutorialBlock): string =>
  block.type === 'table' ? block.rows.flat().join('') : block.type === 'code' ? block.text : spanText(block.spans);
const recipe = (name: string) => RECIPES.find(r => r.name === name)!;

function outputText(s: StructuredRecipe): string {
  return norm([
    ...s.intro.map(blockText), s.servingNote ?? '', ...s.ingredients.map(row => row.name + row.amount),
    ...s.calcNotes.map(blockText), ...s.tools,
    ...s.steps.map(entry => entry.kind === 'step' ? spanText(entry.spans) + entry.notes.map(spanText).join('')
      : entry.kind === 'group' ? entry.title : blockText(entry.block)),
    ...s.tips.map(blockText), ...s.extras.flatMap(extra => [extra.title, ...extra.blocks.map(blockText)]),
  ].join('|'));
}

test('321 份全部能结构化：都有用料和至少一步，简介里不再有难度行', () => {
  for (const r of RECIPES) {
    const s = structureRecipe(r.tutorial);
    assert.ok(s.ingredients.length > 0, r.name);
    assert.ok(s.steps.some(entry => entry.kind === 'step'), r.name);
    assert.ok(!s.intro.some(block => /预估烹饪难度/.test(blockText(block))), r.name);
  }
});

test('不丢内容：原教程里除难度行和四个固定小节标题外的每段文字都在结构化结果里', () => {
  const FIXED = new Set(['必备原料和工具', '计算', '操作', '附加内容']);
  for (const r of RECIPES) {
    const s = structureRecipe(r.tutorial);
    const out = outputText(s);
    const names = s.ingredients.map(row => norm(row.name.replace(/[（(][^）)]*[）)]/g, ''))).filter(Boolean);
    let section = '';
    for (const block of parseTutorial(r.tutorial)) {
      if (block.type === 'heading' && block.level <= 2) { section = spanText(block.spans).trim(); if (FIXED.has(section)) continue; }
      const text = norm(blockText(block));
      if (!text || /^预估烹饪难度/.test(text)) continue;
      if (section === '必备原料和工具' && block.type === 'item' && !out.includes(text)) {
        // 已在用料里出现的条目有意不重复显示。
        const key = norm(text.replace(/[（(][^）)]*[）)]/g, ''));
        assert.ok(names.some(name => name.includes(key) || key.includes(name)), `${r.name}: ${text}`);
        continue;
      }
      assert.ok(out.includes(text), `${r.name}: ${text}`);
    }
  }
});

test('用料拆成名称和用量；冒号、等号、空格加数量都能识别，拆不开就整行作为名称', () => {
  assert.deepEqual(splitIngredient('鸡翅 10 ～ 12 只'), { name: '鸡翅', amount: '10 ～ 12 只' });
  assert.deepEqual(splitIngredient('五花肉：500g'), { name: '五花肉', amount: '500g' });
  assert.deepEqual(splitIngredient('白糖 = 5g'), { name: '白糖', amount: '5g' });
  assert.deepEqual(splitIngredient('牛奶一盒 约 250ml'), { name: '牛奶一盒', amount: '约 250ml' });
  assert.deepEqual(splitIngredient('蒜头 2~3 瓣'), { name: '蒜头', amount: '2~3 瓣' });
  assert.deepEqual(splitIngredient('酱油（可选）'), { name: '酱油（可选）', amount: '' });
  assert.deepEqual(splitIngredient('酒（任选其一）：'), { name: '酒（任选其一）', amount: '' });

  const cola = structureRecipe(recipe('可乐鸡翅').tutorial);
  assert.equal(cola.servingNote, '按照 1 盘的份量');
  assert.deepEqual(cola.ingredients.slice(0, 2), [{ name: '鸡翅', amount: '10 ～ 12 只', depth: 0 }, { name: '可乐', amount: '500ml', depth: 0 }]);
  assert.deepEqual(cola.tools, []);
  const first = cola.steps[0]!;
  assert.equal(first.kind === 'step' && first.notes.length, 1);

  const mojito = structureRecipe(recipe('Mojito莫吉托').tutorial);
  assert.equal(mojito.servingNote, '每份');
  assert.deepEqual(mojito.tools, ['打碎的冰块', '冰镇苏打水', '压汁器', '海波杯', '研杵']);
  assert.ok(mojito.ingredients.some(row => row.name === '金色朗姆酒' && row.amount === '45ml'));
});

test('「计算」没有清单时用料改用原料表；「操作」里的小标题成为分组，编号全篇连续', () => {
  const fallback = RECIPES.map(r => ({ r, s: structureRecipe(r.tutorial) }))
    .find(({ r }) => !/^## 计算\n[\s\S]*?^\s*(?:[-*+]|\d+[.)])\s/m.test(r.tutorial.split(/^## 操作/m)[0]!));
  assert.ok(fallback, '应存在计算段没有清单的食谱');
  assert.ok(fallback.s.ingredients.every(row => row.amount === ''));
  assert.ok(fallback.s.calcNotes.length > 0);

  const grouped = structureRecipe(recipe('虎皮肘子').tutorial);
  const groups = grouped.steps.filter(entry => entry.kind === 'group');
  assert.ok(groups.length >= 2);
  const numbers = grouped.steps.flatMap(entry => (entry.kind === 'step' ? [entry.number] : []));
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
});
