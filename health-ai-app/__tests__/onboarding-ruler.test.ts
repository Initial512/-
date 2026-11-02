import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRulerValue, rulerOffsetToValue, rulerValueToOffset } from '../src/features/health/rulerMath.ts';
import { assessHealth, parseHealthNumber, type HealthInput } from '../src/domain/health/nutritionPlan.ts';

for (const [name, min, max] of [['height', 100, 250], ['weight', 25, 350]] as const) {
  test(`${name}: ruler boundaries, overscroll, non-finite and decimal round trips`, () => {
    assert.equal(clampRulerValue(min - 1, min, max), min);
    assert.equal(clampRulerValue(max + 1, min, max), max);
    for (const bad of [NaN, Infinity, -Infinity]) assert.equal(clampRulerValue(bad, min, max), min);
    assert.equal(rulerOffsetToValue(-1200, min, max), min);
    assert.equal(rulerOffsetToValue(1e8, min, max), max);
    assert.equal(rulerOffsetToValue(NaN, min, max), min);
    for (let tenth = min * 10; tenth <= max * 10; tenth++) {
      const value = tenth / 10;
      assert.equal(rulerOffsetToValue(rulerValueToOffset(value, min, max), min, max), value);
    }
    assert.equal(rulerOffsetToValue(12, min, max), min + 0.1);
    assert.equal(rulerOffsetToValue(120, min, max), min + 1);
    assert.equal(rulerValueToOffset(min - 4, min, max), 0);
    assert.equal(rulerValueToOffset(max + 4, min, max), (max - min) * 120);
  });
}
test('text fallback retains existing unrestricted decimal precision, missing values and invalid drafts', () => {
  const input: HealthInput = { age: 30, heightCm: parseHealthNumber('180.56789'), weightKg: parseHealthNumber('80.123456'), sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' };
  assert.equal(input.heightCm, 180.56789);
  assert.equal(input.weightKg, 80.123456);
  assert.equal(assessHealth(input).kind, 'eligible');
  assert.equal(parseHealthNumber(''), null);
  for (const value of ['1e2', '-70', '70,1']) assert.ok(Number.isNaN(parseHealthNumber(value)));
  assert.equal(assessHealth({ ...input, heightCm: 99.99 }).kind, 'invalid');
  assert.equal(assessHealth({ ...input, weightKg: 350.01 }).kind, 'invalid');
});
