import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBmi } from '../src/domain/health/bmi.ts';

test('BMI uses kg and centimetres, preserves precision, rejects invalid and missing values', () => {
  assert.ok(Math.abs(calculateBmi(74.5,178)!-23.51344527206161)<1e-10);
  assert.equal(calculateBmi(72,200),18);
  for (const value of [null,undefined,0,-1,NaN,Infinity]) {
    assert.equal(calculateBmi(value,178),null);
    assert.equal(calculateBmi(74.5,value),null);
  }
});

test('体重显示取最近0.5，原始值保留精度', async () => {
  const { formatWeightKg, roundWeightKg } = await import('../src/domain/health/bodyMeasurement.ts');
  for (const [weightKg,display] of [[81.2,'81.0'],[81.3,'81.5']] as const) {
    assert.equal(formatWeightKg(weightKg),display);
    assert.equal(Number(formatWeightKg(weightKg)),roundWeightKg(weightKg));
  }
  for (const value of [65.123456, 74.5, -1.3]) assert.match(formatWeightKg(value),/^-?\d+\.[05]$/);
});

test('中国 BMI 分类的边界、比例色带及指针位置一致', async () => {
  const { classifyBmi, BMI_BANDS, bmiPosition } = await import('../src/domain/health/bmi.ts');
  for (const [value, label] of [[18.4999,'偏瘦'],[18.5,'正常'],[23.9999,'正常'],[24,'超重'],[27.9999,'超重'],[28,'肥胖']] as const) {
    assert.equal(classifyBmi(value)?.label,label);
    assert.equal(classifyBmi(calculateBmi(value*4,200))?.label,label);
  }
  assert.equal(BMI_BANDS.reduce((sum,b)=>sum+b.max-b.min,0),17);
  for (const band of BMI_BANDS) {
    assert.equal(bmiPosition(band.min),(band.min-15)/17);
    assert.equal(bmiPosition(band.max),(band.max-15)/17);
  }
  assert.equal(bmiPosition(24.8),(24.8-15)/17);
  assert.equal(bmiPosition(10),0); assert.equal(bmiPosition(40),1);
  for (const bad of [null,undefined,NaN,Infinity,0,-1]) assert.equal(classifyBmi(bad),null);
});
