import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRulerValue, formatBodyMeasurement, formatRulerLabel, isRulerLabelVisible, rulerOffsetToValue, rulerValueToOffset } from '../src/features/health/rulerMath.ts';
import { parseHeightInput, parseWeightInput, effectiveProfile } from '../src/domain/health/profileDetails.ts';
import { assessHealth, parseHealthNumber, type HealthInput } from '../src/domain/health/nutritionPlan.ts';

for (const [name, min, max, step] of [['age', 1, 120, 1], ['height', 100, 250, 1], ['weight', 25, 350, 0.5]] as const) {
  test(`${name}: ruler boundaries, overscroll, non-finite and decimal round trips`, () => {
    assert.equal(clampRulerValue(min - 1, min, max), min);
    assert.equal(clampRulerValue(max + 1, min, max), max);
    for (const bad of [NaN, Infinity, -Infinity]) assert.equal(clampRulerValue(bad, min, max), min);
    assert.equal(rulerOffsetToValue(-1200, min, max, step), min);
    assert.equal(rulerOffsetToValue(1e8, min, max, step), max);
    assert.equal(rulerOffsetToValue(NaN, min, max, step), min);
    for (let tenth = min * 10; tenth <= max * 10; tenth++) {
      const value = tenth / 10;
      assert.equal(rulerOffsetToValue(rulerValueToOffset(value, min, max, step), min, max, step), Math.round(value / step) * step);
    }
    assert.equal(rulerOffsetToValue(12, min, max, step), min + step);
    assert.equal(rulerOffsetToValue(120, min, max, step), min + 10 * step);
    assert.equal(rulerValueToOffset(min - 4, min, max, step), 0);
    assert.equal(rulerValueToOffset(max + 4, min, max, step), (max - min) / step * 12);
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

test('one decimal presentation never changes the raw input or saved measurement precision', () => {
  for (const [raw, display] of [['65', '65.0'], ['80.123456', '80.0'], ['', ''], ['1e2', '1e2'], ['70.', '70.']]) {
    const before = parseHealthNumber(raw!);
    assert.equal(formatBodyMeasurement(raw!), display);
    assert.equal(parseHealthNumber(raw!), before);
  }
  const draft = {heightCm: '180.56789', weightKg: '80.123456'};
  assert.equal(formatBodyMeasurement(draft.heightCm, 0), '181');
  assert.equal(formatBodyMeasurement(draft.weightKg), '80.0');
  const saved = JSON.parse(JSON.stringify({heightCm: parseHealthNumber(draft.heightCm), weightKg: parseHealthNumber(draft.weightKg)}));
  assert.deepEqual(saved, {heightCm: 180.56789, weightKg: 80.123456});
});

test('身高显示四舍五入、手动输入保存整数，未编辑旧值保留原精度', () => {
  for (const [raw, expected] of [['172', 172], ['180.49', 180], ['180.5', 181], ['180.56789', 181]] as const) {
    assert.equal(formatBodyMeasurement(raw, 0), String(expected));
    assert.equal(parseHeightInput(raw), expected);
  }
  assert.equal(parseHeightInput(''), null);
  assert.ok(Number.isNaN(parseHeightInput('1e2')));
  const input: HealthInput = {age:30,heightCm:180.56789,weightKg:80.123456,sex:'male',activity:'moderate',goal:'maintain',healthScope:'general'};
  const numbers = {age:'30',heightCm:'180.56789',weightKg:'80.123456',bodyFat:''};
  const legacy = effectiveProfile(input, numbers, '', true, 0);
  assert.equal(legacy.heightCm, 180.56789);
  assert.equal(formatBodyMeasurement(String(legacy.heightCm), 0), '181');
  assert.equal(effectiveProfile(input, {...numbers,heightCm:'172.5'}, '', true, 0).heightCm, 173);
  assert.equal(legacy.weightKg, 80.123456);
  assert.equal(input.heightCm, 180.56789);
});

test('身高半步吸附为整数，体重以0.5吸附', () => {
  assert.equal(rulerOffsetToValue(5.9, 100, 250, 1), 100);
  assert.equal(rulerOffsetToValue(6, 100, 250, 1), 101);
  assert.equal(rulerOffsetToValue(18, 100, 250, 1), 102);
  assert.equal(rulerOffsetToValue(12, 25, 350), 25.5);
  assert.equal(formatBodyMeasurement('65'), '65.0');
});

test('体重显示与手动保存按最近0.5，旧值未编辑不回写', () => {
  for (const [raw, expected] of [['81',81],['81.2',81],['81.3',81.5],['81.25',81.5],['81.74',81.5],['81.75',82],['25',25],['350',350]] as const) {
    assert.equal(parseWeightInput(raw),expected);
    assert.equal(formatBodyMeasurement(raw),expected.toFixed(1));
  }
  assert.equal(parseWeightInput(''),null);
  for (const raw of ['1e2','-70','70,1','70.']) assert.ok(Number.isNaN(parseWeightInput(raw)));
  const input: HealthInput = {age:30,heightCm:180.56789,weightKg:81.2,sex:'male',activity:'moderate',goal:'maintain',healthScope:'general'};
  const numbers = {age:'30',heightCm:'180.56789',weightKg:'81.2',bodyFat:''};
  assert.equal(effectiveProfile(input,numbers,'',true,0).weightKg,81.2);
  assert.equal(effectiveProfile(input,{...numbers,weightKg:'81.3'},'',true,0).weightKg,81.5);
  assert.equal(input.weightKg,81.2);
  assert.equal(rulerOffsetToValue(5.9,25,350),25);
  assert.equal(rulerOffsetToValue(6,25,350),25.5);
  assert.equal(rulerOffsetToValue(18,25,350),26);
});


test('刻度标签按实际宽度和中心位置判断完整可见，渐隐不放宽边界', () => {
  for (const viewport of [272, 302]) {
    for (const width of [14.5, 23, 31.75]) {
      assert.equal(isRulerLabelVisible(width / 2, width, viewport), true);
      assert.equal(isRulerLabelVisible(viewport - width / 2, width, viewport), true);
      assert.equal(isRulerLabelVisible(width / 2 - 0.01, width, viewport), false);
      assert.equal(isRulerLabelVisible(viewport - width / 2 + 0.01, width, viewport), false);
      assert.equal(isRulerLabelVisible(-1, width, viewport), false);
      assert.equal(isRulerLabelVisible(viewport + 1, width, viewport), false);
    }
    assert.equal(isRulerLabelVisible(10, 14, viewport), true);
    assert.equal(isRulerLabelVisible(10, 23, viewport), false);
    assert.equal(isRulerLabelVisible(viewport / 2, viewport + 1, viewport), false);
  }
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.equal(isRulerLabelVisible(bad, 20, 280), false);
    assert.equal(isRulerLabelVisible(140, bad, 280), false);
    assert.equal(isRulerLabelVisible(140, 20, bad), false);
  }
  assert.equal(isRulerLabelVisible(140, 0, 280), false);
});

test('体重刻度整数省略.0，非整数保留一位，大数字仍为一位小数', () => {
  for (const [value, label] of [[60, '60'], [65, '65'], [70, '70'], [62.5, '62.5'], [25, '25'], [350, '350']] as const) {
    assert.equal(formatRulerLabel(value), label);
  }
  assert.equal(formatBodyMeasurement('65.5'), '65.5');
  assert.equal(formatBodyMeasurement('81.2'), '81.0');
});


test('旧值81.2→81.0与身高181：同一取整显示值驱动指针，误差小于半步', () => {
  for (const [raw,min,max,step] of [['81.2',25,350,0.5],['81.3',25,350,0.5],['180.56789',100,250,1],['172',100,250,1]] as const) {
    const shown=Number(formatBodyMeasurement(raw,step===1?0:1));
    const offset=rulerValueToOffset(shown,min,max,step);
    const pointer=min+offset/12*step;
    assert.ok(Math.abs(pointer-shown)<step/2,`${raw}: ${pointer} vs ${shown}`);
    assert.equal(rulerOffsetToValue(offset,min,max,step),shown);
  }
});
