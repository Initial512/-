import test from 'node:test';
import assert from 'node:assert/strict';
import { displayFoodName, formatMealTitle } from '../src/utils/foodDisplay.ts';
import { mealTitle } from '../src/features/meals/presentation.ts';

test('displayFoodName removes Chinese, English, multiple and nested parentheses', () => {
  for (const [name, expected] of [
    ['  麦当劳薯条（大份） (估算)  ', '麦当劳薯条'],
    ['米饭（说明(内层)）', '米饭'], ['米饭(说明（内层）)', '米饭'],
    ['红油（说明）抄手', '红油抄手'], ['青菜（未闭合', '青菜'],
    ['青菜(未闭合（内层）', '青菜'], ['  3.5% 牛奶  ', '3.5% 牛奶'],
  ]) assert.equal(displayFoodName(name!), expected);
});

test('displayFoodName falls back to the exact original when cleanup is empty', () => {
  for (const name of ['（仅说明）', ' (备注) ', '(未闭合', '', '   ']) {
    assert.equal(displayFoodName(name), name);
  }
});

test('formatMealTitle counts cleaned names in first-occurrence order without changing input', () => {
  const names = Object.freeze(['麦当劳薯条（大份）', '可乐(小杯)', '麦当劳薯条', '麦当劳薯条(小份)', '麦当劳薯条（中份）', '可乐']);
  assert.equal(formatMealTitle(names), '麦当劳薯条 ×4、可乐 ×2');
  assert.equal(names[0], '麦当劳薯条（大份）');
  assert.equal(formatMealTitle(['米饭', '青菜']), '米饭、青菜');
  assert.equal(formatMealTitle(['米饭', '米饭', '青菜'], ' · '), '米饭 ×2 · 青菜');
  assert.equal(formatMealTitle([]), '');
  assert.equal(formatMealTitle(['（备注）', '（备注）']), '（备注） ×2');
});

test('mealTitle keeps the no-food fallback', () => {
  assert.equal(mealTitle(), '餐食照片');
});
