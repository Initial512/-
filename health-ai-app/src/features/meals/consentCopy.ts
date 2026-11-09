/**
 * 费用确认文案：单次请求内测模式与生产模式必须显式区分。
 * 纯函数，可在 node:test 中分别验证两种模式；模式默认来自构建期常量。
 */
import { isSingleRequestTestMode } from '../../config/featureFlags.ts';

export const SINGLE_REQUEST_NOTICE = '本次确认仅发送 1 次请求，失败不会自动重试。';
export const PRODUCTION_RETRY_NOTICE = '首次请求可能收费，最多自动重试 2 次，每次重试也可能收费。';

/** 结果页「重新识别」与局部纠正弹窗。 */
export function retryDialogNotice(single = isSingleRequestTestMode()): string {
  return single ? SINGLE_REQUEST_NOTICE : PRODUCTION_RETRY_NOTICE;
}

/** 首次拍照/选图的识别确认说明。 */
export function captureConsentNote(single = isSingleRequestTestMode()): string {
  return single
    ? '发送这张照片给 DeepSeek；本次确认仅发送 1 次请求，失败不会自动重试。'
    : '发送这张照片给 DeepSeek；首次请求可能收费，最多自动重试两次，每次都可能收费。';
}

/** 追加照片的「确认费用并识别」弹窗。 */
export function appendConsentText(single = isSingleRequestTestMode(), uncertain = false): string {
  if (uncertain) {
    return single
      ? '上次请求可能已送达，继续识别可能重复收费；本次确认仅发送 1 次请求，失败不会自动重试。'
      : '上次请求可能已送达，继续识别可能重复收费。';
  }
  return single
    ? '将发送这张新增照片，本次确认仅发送 1 次请求，失败不会自动重试。'
    : '将发送这张新增照片，首次请求及最多两次自动重试都可能收费。';
}

/** 隐私说明的发送与费用段落。 */
export function privacySendLine(single = isSingleRequestTestMode()): string {
  return single
    ? '识别每张照片最多发送 1 次请求，失败不会自动重试；再次主动启动识别可能产生费用。'
    : '识别最多自动重试两次。自动重试、手动重试都可能产生费用；请求结果不确定时再次发送，也可能重复计费。';
}
