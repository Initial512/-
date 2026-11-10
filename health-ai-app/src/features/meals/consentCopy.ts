/**
 * 识别发送与费用文案：单次请求内测模式与生产模式必须显式区分。
 * 纯函数，可在 node:test 中分别验证两种模式；模式默认来自构建期常量。
 *
 * 当前行为（两种模式一致）：用户每次主动识别最多发送 1 次 AI 请求，失败不会自动重试，需要用户主动重试。
 * 旧的逐次「确认费用并识别」弹窗文案已随弹窗删除。
 */
import { isSingleRequestTestMode } from '../../config/featureFlags.ts';

/** 隐私说明的发送与费用段落。 */
export function privacySendLine(single = isSingleRequestTestMode()): string {
  return single
    ? '识别每张照片最多发送 1 次请求，失败不会自动重试；再次主动启动识别可能产生费用。'
    : '每次主动识别最多发送 1 次请求，失败不会自动重试，需要你主动重试；每次请求都可能产生费用，请求结果不确定时再次发送也可能重复计费。';
}
