import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateDashboard, zeroNutrients, type DashboardMeal } from '../src/domain/dashboard/dashboard.ts';
import { calorieOverCopy, nutrientBalance, dietInsight, mealCalories } from '../src/features/records/dietPresentation.ts';
const target = { kcal: 2020, protein: 101, fat: 67.3, carbs: 252.5, methodVersion: 'test' };
const meal = (hour = 12, overrides: Partial<DashboardMeal> = {}): DashboardMeal => ({ id: String(hour), capturedAt: Date.UTC(2026, 10, 2, hour - 8), tzOffset: 480, mealType: null, status: 'completed', names: [], photoPath: null, nutrition: { kcal: 1564, low: 1400, high: 1700, protein: 104.5, fat: 57, carbs: 159.2 }, incomplete: false, ...overrides });
const data = () => aggregateDashboard('2026-11-02', [meal()], target);
test('balance distinguishes over, reached, remaining and clamps full rings', () => {
  assert.deepEqual(nutrientBalance(104.5, 101, 'g'), { over: true, progress: 1, amount: 3.5, text: '超出 3.5g' });
  assert.equal(nutrientBalance(90, 101, 'g').text, '剩余 11.0g');
  assert.equal(nutrientBalance(101, 101, 'g').over, false);
  assert.equal(nutrientBalance(101, 101, 'g').text, '剩余 0.0g');
  assert.equal(nutrientBalance(2100, 2020, 'kcal').text, '超出 80 kcal');
  assert.equal(nutrientBalance(0, 2020, 'kcal').text, '剩余 2020 kcal');
  assert.equal(nutrientBalance(101.01, 101, 'g').text, '超出 <0.1g');
});
test('unknown, invalid goals and partial data do not imply a remaining amount', () => {
  for (const target of [undefined, null, 0, -1, NaN, Infinity]) assert.equal(nutrientBalance(104, target, 'g').progress, null);
  for (const value of [undefined, null, -1, NaN, Infinity]) assert.equal(nutrientBalance(value, 101, 'g').text, '—');
  assert.equal(nutrientBalance(104.5, 101, 'g', true).over, false);
});
test('insight handles empty, no goal, unknown and partial records neutrally', () => {
  assert.match(dietInsight(aggregateDashboard('2026-11-02', [], target), 9), /没有餐食记录/);
  assert.match(dietInsight(aggregateDashboard('2026-11-02', [meal()], null), 9), /确认目标/);
  for (const m of [meal(12, { nutrition: null }), meal(12, { incomplete: true })]) {
    const text = dietInsight(aggregateDashboard('2026-11-02', [m], target), 18);
    assert.match(text, /暂不比较目标/); assert.doesNotMatch(text, /超出|还剩余/);
  }
});
test('insight prioritizes calories, then over macros, and uses explicit time input', () => {
  assert.match(dietInsight(data(), 15), /蛋白质已超出 3.5g.*晚餐/);
  assert.match(dietInsight(data(), null), /下一餐/);
  assert.match(dietInsight(data(), 18), /下一餐/);
  const d = data(); d.total!.kcal = 2120;
  assert.equal(dietInsight(d, 15), '比目标多 100 kcal，在合理范围内');
  for (const key of ['fat', 'carbs'] as const) {
    const d = data(); d.total!.protein = 90; d.total![key] = target[key] + 10;
    assert.match(dietInsight(d, 12), /已超出 10.0g/);
  }
});

for (const [over, amount, exceeded] of [[0.4, 0, false], [100, 100, false], [100.4, 100, true], [101, 101, true], [250.6, 251, true]] as const) {
  for (const isToday of [true, false]) {
    test(`calorie copy uses raw boundary and rounded amount: ${over}, today=${isToday}`, () => {
      const hint = exceeded
        ? isToday ? `今天多吃了 ${amount} kcal，明天清淡点就好` : `这天多吃了 ${amount} kcal，偶尔一次没关系`
        : amount === 0 ? '刚好达到目标' : `比目标多 ${amount} kcal，在合理范围内`;
      assert.deepEqual(calorieOverCopy(over, isToday), { amount, exceeded, label: exceeded ? '多吃了' : '基本达标', hint });
      const d = data();
      d.total!.kcal = target.kcal + over;
      const before = JSON.stringify(d);
      assert.equal(dietInsight(d, isToday ? 0 : null), hint);
      assert.equal(JSON.stringify(d), before);
      assert.doesNotMatch(hint, /<1|超出/);
    });
  }
}

test('calorie copy leaves non-positive and invalid differences unchanged and defaults to today', () => {
  for (const over of [0, -0.4, -100, NaN, Infinity, -Infinity]) assert.equal(calorieOverCopy(over), null);
  assert.equal(calorieOverCopy(250.6)?.hint, '今天多吃了 251 kcal，明天清淡点就好');
});
test('insight covers reached goals, remaining and zero intake without mutating input', () => {
  const d = data(); d.total!.protein = 101;
  assert.match(dietInsight(d, 15), /蛋白质已达标/);
  d.total = { ...zeroNutrients() };
  const before = JSON.stringify(d);
  assert.match(dietInsight(d, 12), /热量还剩 2020 kcal/);
  assert.equal(JSON.stringify(d), before);
  d.total = { ...d.total, ...target };
  assert.match(dietInsight(d, 12), /三大营养素均已达到/);
});
test('meal bars use the same local clock boundaries as diet groups, including offset and unknown', () => {
  const hours = [3, 4, 10, 11, 13, 14, 16, 17, 20, 21];
  const rows = hours.map(h => meal(h, { nutrition: { ...zeroNutrients(), kcal: 10 } }));
  assert.deepEqual(mealCalories(rows).map(p => p.kcal), [20, 20, 20, 40]);
  assert.deepEqual(mealCalories([]).map(p => [p.kcal, p.empty]), [[null, true], [null, true], [null, true], [null, true]]);
  assert.equal(mealCalories([meal(12, { nutrition: null, incomplete: true })])[1]!.empty, false);
  assert.equal(mealCalories([meal(12, { nutrition: null, incomplete: true })])[1]!.kcal, null);
  const mixed = mealCalories([meal(), meal(12, { nutrition: null, incomplete: true })])[1]!;
  assert.equal(mixed.kcal, null, 'mixed rows do not expose a partial total');
});

test('periodOf, record rows and mealCalories prefer valid mealType and fall back for legacy values', async () => {
  const { buildRecordRows } = await import('../src/features/records/recordsModel.ts');
  const { periodOf } = await import('../src/domain/meals/period.ts');
  for (const slot of ['早餐', '午餐', '晚餐', '加餐']) assert.equal(periodOf(slot, '12:00'), slot);
  for (const slot of [null, undefined, '', 'legacy']) assert.equal(periodOf(slot, '08:00'), '早餐');
  const meals = [meal(8, { mealType: '晚餐' }), meal(12, { mealType: 'legacy' })];
  assert.deepEqual(mealCalories(meals).map(p => p.kcal), [null, 1564, 1564, null]);
  const rows = buildRecordRows(meals, { hasKey: true, keyPaused: false });
  assert.equal(rows[0]!.mealType, '晚餐');
  assert.deepEqual(rows.map(r => periodOf(r.mealType, r.time)), ['晚餐', '午餐']);
});
