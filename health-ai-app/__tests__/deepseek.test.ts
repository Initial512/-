import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseFoodRecognition, stripCodeFence } from '../src/infrastructure/deepseek/foodRecognition.ts';

import { VALID_RECOGNITION } from './helpers/nodeAdapters.ts';

describe('识别结果解析（不可信输入校验）', () => {
  test('合法 JSON 通过', () => {
    const r = parseFoodRecognition(VALID_RECOGNITION);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.value.food_items[0]?.display_name, '米饭');
      assert.equal(r.value.food_items[0]?.kcal, 195);
      assert.equal(r.value.food_items[0]?.protein_g, 4);
    }
  });

  test('历史 v1 记录仍可读，但缺失营养不会被填造', () => {
    const old = JSON.parse(VALID_RECOGNITION) as { food_items: Record<string, unknown>[] };
    for (const key of ['kcal', 'protein_g', 'fat_g', 'carbs_g']) delete old.food_items[0]![key];
    const result = parseFoodRecognition(JSON.stringify(old));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual([result.value.food_items[0]?.kcal, result.value.food_items[0]?.protein_g,
      result.value.food_items[0]?.fat_g, result.value.food_items[0]?.carbs_g], [null, null, null, null]);
  });

  test('营养字段不完整拒绝；单项超上界判失败，宏量总和超份量按比例缩放', () => {
    const mutate = (fn: (o: Record<string, unknown>) => void) => {
      const o = JSON.parse(VALID_RECOGNITION) as Record<string, unknown>;
      fn(o); return JSON.stringify(o);
    };
    const foods = (o: Record<string, unknown>) => (o.food_items as Record<string, unknown>[])[0]!;
    assert.equal(parseFoodRecognition(mutate(o => { delete foods(o).fat_g; })).ok, false);
    // 热量超过「份量 × 12 kcal/g」：不再静默夹到上限，整份结果判为无法可靠解析。
    assert.equal(parseFoodRecognition(mutate(o => { foods(o).kcal = 99999; })).ok, false);
    assert.equal(parseFoodRecognition(mutate(o => { foods(o).protein_g = 99999; })).ok, false);
    const result = parseFoodRecognition(mutate(o => {
      const item = foods(o); item.kcal = 1800; item.protein_g = 100; item.fat_g = 100; item.carbs_g = 100;
    }));
    assert.equal(result.ok, true);
    if (result.ok) {
      const item = result.value.food_items[0]!;
      assert.equal(item.kcal, 1800);
      assert.equal(item.protein_g! + item.fat_g! + item.carbs_g!, 150);
    }
  });

  test('允许 ```json 代码块围栏', () => {
    assert.equal(stripCodeFence('```json\n{"a":1}\n```'), '{"a":1}');
    assert.ok(parseFoodRecognition('```json\n' + VALID_RECOGNITION + '\n```').ok);
  });

  const mutate = (fn: (o: Record<string, unknown>) => void): string => {
    const o = JSON.parse(VALID_RECOGNITION) as Record<string, unknown>;
    fn(o);
    return JSON.stringify(o);
  };
  const item0 = (o: Record<string, unknown>) => (o.food_items as Record<string, unknown>[])[0]!;

  const bad: [string, string][] = [
    ['非 JSON', '这是一份米饭'],
    ['顶层为数组', '[]'],
    ['缺少 food_items', mutate((o) => delete o.food_items)],
    ['区间不满足 lower<=est<=upper', mutate((o) => (item0(o).portion_lower_g = 300))],
    ['负份量', mutate((o) => (item0(o).estimated_portion_g = -1))],
    ['份量为字符串', mutate((o) => (item0(o).estimated_portion_g = '150'))],
    ['空名称', mutate((o) => (item0(o).display_name = ' '))],
    ['布尔字段类型错误', mutate((o) => (o.unreliable_image = 'false'))],
    ['条目过多', mutate((o) => (o.food_items = Array.from({ length: 21 }, () => item0(o))))],
    ['超长名称', mutate((o) => (item0(o).display_name = 'x'.repeat(201)))],
  ];
  for (const [name, content] of bad) {
    test(`拒绝：${name}`, () => {
      assert.equal(parseFoodRecognition(content).ok, false);
    });
  }
});
