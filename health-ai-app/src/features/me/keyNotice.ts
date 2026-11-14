import { keyFailureText, type KeySetupOutcome } from '../../application/keySetup.ts';

export type KeyOutcomeOperation = 'test' | 'replace' | 'retest';
export type KeyOutcomeNotice = { text: string; tone: 'normal' | 'warn' | 'error' };

export function keyOutcomeNotice(outcome: KeySetupOutcome, pending: number, operation: KeyOutcomeOperation): KeyOutcomeNotice {
  const reason = 'errorClass' in outcome ? outcome.reason ?? keyFailureText(outcome.errorClass) : null;
  switch (outcome.kind) {
    case 'verified':
      return { text: pending ? '测试成功，Key 已保存。排队照片仍需手动启动识别。' : '测试成功，Key 已保存。', tone: 'normal' };
    case 'rejected':
      return { text: `测试没有成功：${reason}。${outcome.keptExisting ? '原来的 Key 没有改变。' : 'Key 没有保存。'}`, tone: 'error' };
    case 'kept_existing':
      return { text: `测试没有成功：${reason}。${operation === 'replace' ? '新 Key 没有保存，原来的 Key 没有改变。' : '当前 Key 保持原样。'}`, tone: 'warn' };
    case 'saved_unverified':
      return { text: `测试没有成功：${reason}。Key 已保存在本机，但尚未验证。`, tone: 'warn' };
    case 'invalid_format':
      return { text: outcome.reason, tone: 'error' };
    case 'busy':
      return { text: '正在测试，请稍候。', tone: 'normal' };
    case 'superseded':
      return { text: 'Key 操作已失效，测试结果未保存。请重新读取当前状态。', tone: 'warn' };
  }
}

/** One outcome message replaces the broader saved/paused status callout until it is cleared. */
export function shouldShowKeyStatusCallout(hasOutcomeMessage: boolean): boolean {
  return !hasOutcomeMessage;
}
