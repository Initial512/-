import test from 'node:test';
import assert from 'node:assert/strict';
import { previewFeaturesFor } from '../src/config/previewFeatures.ts';
import { initialNav, navReducerWithPreview as navReducer } from '../src/app/navigation/stack.ts';
import { calculateBmi } from '../src/features/weight/bmi.ts';
import { MOCK_WEIGHT, buildWeightTrendData } from '../src/features/preview/mockWeightData.ts';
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
  assert.equal(real.series,MOCK_WEIGHT.series);
  assert.equal(buildWeightTrendData({profile:{input:{weightKg:70,heightCm:null}}} as PlanningState).sample.height,true);
});
