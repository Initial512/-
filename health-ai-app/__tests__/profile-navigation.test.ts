import test from 'node:test';
import assert from 'node:assert/strict';
import { initialProfileMode, confirmedProfileDestination } from '../src/features/health/profileNavigation.ts';
import { initialNav, navReducer, currentRoute } from '../src/app/navigation/stack.ts';
import { readFileSync } from 'node:fs';
const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('view opens overview, field arrows open the same route at their original wizard step', () => {
  assert.equal(initialProfileMode(false),'overview');
  for (let step=0;step<5;step++) assert.equal(initialProfileMode(false,step),'edit');
  assert.equal(initialProfileMode(true),'edit');
  assert.match(read('src/features/me/StaticScreens.tsx'),/onView=\{\(\) => onOpen\('health'\)\}/);
  assert.match(read('src/features/health/ProfileSummary.tsx'),/onPress=\{unbuilt \? \(\) => onEdit\(0\) : onView \?\? \(\(\) => onEdit\(0\)\)\}/);
});
test('confirm returns to existing overview; onboarding exits home; repeated view entry does not duplicate pages', () => {
  assert.equal(confirmedProfileDestination(false),'overview');
  assert.equal(confirmedProfileDestination(true),'home');
  const route={name:'health' as const,onboarding:false};
  const opened=navReducer(initialNav({name:'me'}),{type:'push',route});
  const repeated=navReducer(opened,{type:'push',route});
  assert.equal(repeated.stack.length,2);assert.deepEqual(currentRoute(repeated),route);
  assert.deepEqual(currentRoute(navReducer(repeated,{type:'pop'})),{name:'me'});
  const source=read('src/features/health/HealthProfileScreen.tsx');
  assert.match(source,/else if \(mode === 'edit' && !onboarding\) \{ setMode\('overview'\)/);
  assert.doesNotMatch(source,/计算新的参考目标|查看尚未确认的草稿|查看已确认目标与历史/);
});
test('home nutrition cards have no overview, button wrappers or click feedback', () => {
  const source=read('src/features/dashboard/MoonlightHome.tsx');
  assert.doesNotMatch(source,/今日概况|setOverview|rememberFocus|ref=\{lens\}|<Sheet/);
  assert.match(source,/accessibilityLabel=\{.已摄入目标热量的 \$\{consumedPercent\}%/);
  assert.match(source,/<Card style=\{s.metric\}>/);
  assert.match(source,/<Card key=\{key\} style=\{s.metric\}>/);
});
