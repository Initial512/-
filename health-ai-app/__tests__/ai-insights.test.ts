import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { currentRoute, initialNav, navReducer } from '../src/app/navigation/stack.ts';
import { describeMealStatus, type MealStatusInput } from '../src/features/meals/mealStatus.ts';
import { insightTitle } from '../src/features/ai/insightPresentation.ts';

const status = (changes: Partial<MealStatusInput> = {}) => describeMealStatus({
  status: 'completed', recognition: { quality: 'reliable', candidateCount: 1 }, hasNutrition: false,
  photoAvailable: true, hasKey: true, keyPaused: false, ...changes,
});

test('AI 识别页：不可靠、待确认或未完成的候选名称不当作识别结果展示', () => {
  const names = ['疑似面条'];
  assert.equal(insightTitle(status({ recognition: { quality: 'unreliable', candidateCount: 1 } }), names, 'unreliable'), '无法可靠识别');
  assert.equal(insightTitle(status({ status: 'needs_confirmation' }), names, 'reliable'), '疑似面条');
  assert.equal(insightTitle(status({ status: 'processing' }), names, 'reliable'), '正在识别');
  assert.equal(insightTitle(status({ hasNutrition: true, recognition: { quality: 'unreliable', candidateCount: 1 } }), names, 'unreliable'), '餐食识别');
  assert.equal(insightTitle(status(), ['米饭'], 'reliable'), '米饭');
});

test('AI 识别页：从首页进入，可继续进入餐食或 Key 并逐级返回', () => {
  const home = initialNav();
  const ai = navReducer(home, { type: 'push', route: { name: 'aiInsights' } });
  assert.deepEqual(navReducer(ai, { type: 'push', route: { name: 'aiInsights' } }), ai);
  for (const route of [{ name: 'meal', mealId: 'm1' } as const, { name: 'aiKey' } as const]) {
    const next = navReducer(ai, { type: 'push', route });
    assert.deepEqual(currentRoute(next), route);
    assert.deepEqual(currentRoute(navReducer(next, { type: 'pop' })), { name: 'aiInsights' });
  }
  assert.deepEqual(currentRoute(navReducer(ai, { type: 'pop' })), { name: 'home' });
  const homeScreen = readFileSync('src/features/dashboard/MoonlightHome.tsx', 'utf8');
  assert.doesNotMatch(homeScreen, /识别工具|查看 AI 识别结果/);
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /case 'aiInsights':\s*case 'records':[\s\S]*?<RecordsScreen/);
});
