import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyOutcomeNotice, shouldShowKeyStatusCallout } from '../src/features/me/keyNotice.ts';

const screenSource = readFileSync(new URL('../src/features/me/AiKeyScreen.tsx', import.meta.url), 'utf8');
const privacySource = readFileSync(new URL('../src/features/me/StaticScreens.tsx', import.meta.url), 'utf8');
const consentSource = readFileSync(new URL('../src/features/meals/consentCopy.ts', import.meta.url), 'utf8');

test('新 Key 暂时失败并保存为未验证时只显示一个与当前状态一致的提示', () => {
  const notice = keyOutcomeNotice({ kind: 'saved_unverified', errorClass: 'network' }, 0, 'test');
  assert.match(notice.text, /Key 已保存在本机，但尚未验证/);
  assert.equal(shouldShowKeyStatusCallout(true), false);
});

test('替换 Key 失败时说明新 Key 未保存，并隐藏旧 Key 状态提示', () => {
  const notice = keyOutcomeNotice({ kind: 'kept_existing', errorClass: 'bad_request' }, 0, 'replace');
  assert.match(notice.text, /新 Key 没有保存，原来的 Key 没有改变/);
  assert.doesNotMatch(notice.text, /Key 已保存/);
  assert.equal(shouldShowKeyStatusCallout(true), false);
});

test('重新测试失败只说明现有 Key 保持原样，不误称有新 Key 未保存', () => {
  const notice = keyOutcomeNotice({ kind: 'kept_existing', errorClass: 'timeout' }, 0, 'retest');
  assert.match(notice.text, /当前 Key 保持原样/);
  assert.doesNotMatch(notice.text, /新 Key/);
  assert.equal(shouldShowKeyStatusCallout(false), true);
});

test('AI 与 Key 页面在结果提示存在时隐藏状态提示，避免同屏相互矛盾', () => {
  assert.match(screenSource, /shouldShowKeyStatusCallout\(message !== null\) && kind === 'unverified'/);
  assert.match(screenSource, /shouldShowKeyStatusCallout\(message !== null\) && kind === 'paused'/);
});

test('Key 测试与旧任务恢复使用两个确认步骤；恢复弹层取消保留等待状态', () => {
  assert.match(screenSource, /Key 测试本身不会启动它们/);
  assert.match(screenSource, /kind: 'resume'/);
  assert.match(screenSource, /resolveAuthorizedQueueResume\(deps, 'later'\)/);
  assert.match(screenSource, /onCancel=\{deferResume\}/);
  assert.match(screenSource, /onConfirm=\{\(\) => \{ void continueAuthorizedQueue\(\); \}\}/);
  assert.match(screenSource, /已有照片仍需从餐食记录手动启动/);
  assert.doesNotMatch(screenSource, /if \(outcome\.kind === 'verified'\) onStartQueue\(\)/);
});

test('隐私说明集中保留本地存储、发送费用、Key 保存与删除信息', () => {
  for (const detail of ['本机数据', '发送与费用', '系统安全存储', '失败不会自动重试', '删除餐食']) {
    assert.ok(privacySource.includes(detail) || consentSource.includes(detail), detail);
  }
  assert.doesNotMatch(screenSource, /费用由你的 DeepSeek 账户承担/);
  assert.doesNotMatch(screenSource, /Key 存在系统安全存储里，不进数据库、日志和备份/);
  assert.doesNotMatch(screenSource, /删除后不再识别新照片，已有记录都保留/);
});
