import test from 'node:test';
import assert from 'node:assert/strict';
import { previewFeaturesFor } from '../src/config/previewFeatures.ts';
import { initialNav, navReducerWithPreview as navReducer } from '../src/app/navigation/stack.ts';
import { calculateBmi } from '../src/features/weight/bmi.ts';
import { MOCK_WEIGHT, buildWeightTrendData, weightSeriesStats } from '../src/features/preview/mockWeightData.ts';
import type { PlanningState } from '../src/infrastructure/persistence/healthRepository.ts';

test('weight preview is development only; release navigation rejects every entry action', () => {
  assert.equal(previewFeaturesFor(true).weightTrend, true);
  assert.equal(previewFeaturesFor(false).weightTrend, false);
  const state = initialNav({name:'me'});
  assert.deepEqual(initialNav({name:'weightTrend'}),initialNav());
  for (const type of ['push','replaceTop'] as const) assert.equal(navReducer(state,{type,route:{name:'weightTrend'}},false),state);
  assert.deepEqual(navReducer(state,{type:'reset',stack:[{name:'me'},{name:'weightTrend'}]},false),state);
  assert.deepEqual(navReducer(state,{type:'reset',stack:[{name:'weightTrend'}]},false),initialNav());
  const opened = navReducer(state,{type:'push',route:{name:'weightTrend'}},true);
  assert.equal(opened.stack.at(-1)?.name,'weightTrend');
  assert.deepEqual(navReducer(opened,{type:'pop'},true),state);
});
test('BMI uses kg and centimetres, preserves precision, rejects invalid and missing values', () => {
  assert.ok(Math.abs(calculateBmi(74.5,178)!-23.51344527206161)<1e-10);
  assert.equal(calculateBmi(72,200),18);
  for (const value of [null,undefined,0,-1,NaN,Infinity]) {
    assert.equal(calculateBmi(value,178),null);
    assert.equal(calculateBmi(74.5,value),null);
  }
});
test('mock series have distinct, finite positive measurements and matching labels', () => {
  const {series} = MOCK_WEIGHT;
  assert.equal(Object.keys(series).length,3);
  for (const value of Object.values(series)) {
    assert.ok(value.title && value.comparison && value.points.length>=2);
    assert.equal(new Set(value.points.map(p=>p.label)).size,value.points.length);
    for (const point of value.points) assert.ok(point.label && Number.isFinite(point.kg) && point.kg>0);
  }
  assert.notDeepEqual(series.day.points,series.week.points);
  assert.notDeepEqual(series.month.points,series.week.points);
});
test('profile measurements win independently; missing measurements remain explicitly illustrative', () => {
  const mock = buildWeightTrendData(null);
  assert.equal(mock.currentKg,MOCK_WEIGHT.currentKg);
  assert.ok(mock.sample.current && mock.sample.height && mock.sample.history);
  const profile = {profile:{input:{weightKg:70,heightCm:168}}} as PlanningState;
  const real = buildWeightTrendData(profile);
  assert.equal(real.currentKg,70);
  assert.equal(real.heightCm,168);
  assert.equal(real.bmi,calculateBmi(70,168));
  assert.equal(real.sample.current,false);
  assert.equal(real.sample.height,false);
  assert.ok(real.sample.initial && real.sample.target && real.sample.history);
  assert.notEqual(real.series,MOCK_WEIGHT.series);
  assert.equal(buildWeightTrendData({profile:{input:{weightKg:70,heightCm:null}}} as PlanningState).sample.height,true);
});

test('every illustrative period ends at current weight and statistics use its exact points', () => {
  for (const weightKg of [null, 70, 65.123456, 180]) {
    const data = buildWeightTrendData(weightKg === null ? null : {profile:{input:{weightKg}}} as PlanningState);
    for (const series of Object.values(data.series)) {
      assert.equal(series.points.at(-1)!.kg, data.currentKg);
      const stats = weightSeriesStats(series);
      assert.equal(stats.averageKg, series.points.reduce((sum, point) => sum + point.kg, 0) / series.points.length);
      assert.equal(stats.deltaKg, data.currentKg - series.points[0]!.kg);
    }
  }
  assert.equal(MOCK_WEIGHT.series.week.points.at(-1)!.kg, 74.5);
});

test('旧体重仅显示为最近0.5，趋势源数据、统计及BMI保留精度', async () => {
  const { formatWeightKg, roundWeightKg } = await import('../src/domain/health/bodyMeasurement.ts');
  for (const [weightKg,display] of [[81.2,'81.0'],[81.3,'81.5']] as const) {
    const profile = {profile:{input:{weightKg,heightCm:180.56789}}} as PlanningState;
    const data = buildWeightTrendData(profile);
    assert.equal(formatWeightKg(data.currentKg),display);
    assert.equal(data.currentKg,weightKg);
    assert.equal(data.bmi,calculateBmi(weightKg,180.56789));
    for (const series of Object.values(data.series)) {
      assert.equal(formatWeightKg(series.points.at(-1)!.kg),display);
      const stats=weightSeriesStats(series);
      for (const value of [stats.averageKg,stats.deltaKg,...series.points.map(p=>p.kg)]) {
        assert.match(formatWeightKg(value),/^-?\d+\.[05]$/);
        assert.equal(Number(formatWeightKg(value)),roundWeightKg(value));
      }
    }
    assert.equal(profile.profile!.input.weightKg,weightKg);
  }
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
