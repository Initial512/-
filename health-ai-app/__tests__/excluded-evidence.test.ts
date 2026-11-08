import test from 'node:test';
import assert from 'node:assert/strict';
import { carriedExcludedEvidence, excludedItemsFromJson, visibleExcludedEvidence } from '../src/domain/recognition/excludedEvidence.ts';
import type { ExcludedFood } from '../src/domain/recognition/foodRecognition.ts';

const item = (display_name: string, scope: 'shared' | 'uncertain' | 'background' | 'duplicate' = 'shared', visual_evidence = '整鱼覆辣椒'): ExcludedFood => ({
  display_name, visual_evidence, preparation: '烤', exclusion_reason: '个人摄入不明',
  portion: { group: display_name, region: '主盘', scope, kind: 'mixed', size: 'large', basis: '' },
});

test('visible evidence drops counted names, non-shared scopes and repeated evidence', () => {
  const items = [item('香辣烤鱼'), item('香辣烤鱼'), item('火锅', 'uncertain', '桌中锅内食材'), item('背景菜', 'background'), item('米饭')];
  assert.deepEqual(visibleExcludedEvidence(items, ['米饭']).map(food => food.display_name), ['香辣烤鱼', '火锅']);
});

test('carried evidence merges prior excluded and previously carried items without duplicating', () => {
  const prior = JSON.stringify({
    excluded_items: [item('香辣烤鱼'), item('火锅', 'uncertain', '桌中锅内食材')],
    carried_excluded_items: [item('香辣烤鱼'), item('旧共享菜', 'uncertain', '旧证据')],
    portion_warning: true,
  });
  const carried = carriedExcludedEvidence(prior, [item('新照片共享菜')], ['鸡蛋']);
  assert.deepEqual(carried.carried.map(food => food.display_name), ['香辣烤鱼', '火锅', '旧共享菜']);
  assert.equal(carried.portionWarning, true);
  const solved = carriedExcludedEvidence(prior, [], ['香辣烤鱼', '鸡蛋']);
  assert.deepEqual(solved.carried.map(food => food.display_name), ['火锅', '旧共享菜']);
});

test('malformed evidence history is ignored instead of breaking the detail view', () => {
  assert.deepEqual(excludedItemsFromJson({ excluded_items: [{ display_name: '坏数据' }], carried_excluded_items: 'x' }), []);
  assert.deepEqual(carriedExcludedEvidence('{broken', [], []), { carried: [], portionWarning: false });
});
