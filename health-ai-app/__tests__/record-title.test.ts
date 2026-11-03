import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRecordTitle } from '../src/features/records/recordTitle.ts';

test('record title removes Chinese and English parenthetical explanations', () => {
  for (const [input, expected] of [
    ['红油抄手（馄饨/饺子）', '红油抄手'],
    ['红油麻辣汤锅（含豆腐、青菜、粉条等）、冰粉', '红油麻辣汤锅、冰粉'],
    ['炙烤鳗鱼握寿司、白身鱼握寿司（疑似比目鱼）', '炙烤鳗鱼握寿司、白身鱼握寿司'],
    ['米饭(约一碗)、青菜(清炒)', '米饭、青菜'],
  ] as const) assert.equal(formatRecordTitle(input), expected);
});

test('record title removes consecutive and mixed nested pairs', () => {
  for (const input of ['米饭（约一碗）(估计)、青菜', '米饭（说明(内层)）、青菜', '米饭(说明（内层）)、青菜']) {
    assert.equal(formatRecordTitle(input), '米饭、青菜');
  }
  assert.equal(formatRecordTitle('红油（说明）抄手'), '红油抄手');
});

test('record title retains text from unmatched or mismatched parentheses', () => {
  for (const input of ['米饭（未闭合、青菜', '米饭(未闭合、青菜', '米饭（未闭合)、青菜']) {
    assert.equal(formatRecordTitle(input), '米饭未闭合、青菜');
  }
  assert.equal(formatRecordTitle('米饭）、青菜)'), '米饭、青菜');
  assert.equal(formatRecordTitle('米饭（未闭合、青菜(说明)'), '米饭未闭合、青菜');
});

test('record title collapses whitespace without joining ordinary words', () => {
  assert.equal(formatRecordTitle('  rice  (estimated) noodles \n 、 青菜\t'), 'rice noodles、青菜');
});

test('record title cleans separator runs and dangling punctuation while preserving dunhao', () => {
  assert.equal(formatRecordTitle('、米饭、（说明）、，青菜、、。'), '米饭、青菜');
  assert.equal(formatRecordTitle('（说明） / 米饭 / (备注) / 青菜；'), '米饭/青菜');
  assert.equal(formatRecordTitle('米饭：（说明）、青菜'), '米饭、青菜');
});

test('record title supplies a nonempty fallback for blank or explanation-only names', () => {
  for (const input of ['', ' \n\t ', '（仅说明）(备注)', '、，；()', '（()', '）']) {
    assert.equal(formatRecordTitle(input), '餐食记录');
  }
});

test('record title preserves food names, internal punctuation, and recognition status text', () => {
  for (const input of ['米饭、青菜、鱼', '低糖-红豆面包', '3.5% 牛奶', '正在识别', '已保存']) {
    assert.equal(formatRecordTitle(input), input);
  }
});
