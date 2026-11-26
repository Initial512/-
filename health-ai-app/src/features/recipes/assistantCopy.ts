/**
 * 食谱 AI 面板的文案：各种无法推荐的原因。纯函数。
 * 发送内容与可能产生的费用只在隐私页说明，面板内不常驻显示。
 */
import { keyFailureText } from '../../application/keySetup.ts';
import type { RecipeAskResult } from '../../application/recipeAssistant.ts';

export const RECIPE_NO_KEY_TEXT = '还没有配置 DeepSeek Key，暂时无法推荐食谱。';
const SERVICE_UNAVAILABLE = '暂时无法为你推荐食谱，稍后再试吧。';

export interface AssistantNotice { text: string; action?: 'aiKey' }

export function describeAskFailure(result: Exclude<RecipeAskResult, { kind: 'ok' }>): AssistantNotice {
  switch (result.kind) {
    case 'sign_in': return { text: '登录轻食记后可使用 AI 食谱推荐。' };
    case 'service_unavailable':
    case 'unavailable': return { text: SERVICE_UNAVAILABLE };
    case 'quota': return { text: 'AI 推荐额度不足，请稍后再试。' };
    case 'rate_limited': return { text: '发送太频繁，请稍后再试。' };
    case 'server_pending': return { text: '暂未收到推荐结果，请求可能仍在处理。' };
    case 'no_key': return { text: RECIPE_NO_KEY_TEXT, action: 'aiKey' };
    case 'key_paused': return { text: '请先在设置中检查 AI 密钥。', action: 'aiKey' };
    case 'offline': return { text: '暂时无法连接 AI，请稍后再试' };
    case 'recognition_busy': return { text: '正在识别餐食，完成后再试吧。' };
    case 'busy': return { text: '上一条还在处理中，请稍候。' };
    case 'failed': {
      const reason = keyFailureText(result.errorClass);
      if (result.delivery === 'not_sent') return { text: result.errorClass === 'transport_blocked'
        ? '当前环境无法发送请求，未产生费用。' : `${reason}，请求未发出。` };
      if (result.keyPaused) return { text: `${reason}，请到设置检查 AI 密钥。`, action: 'aiKey' };
      if (result.delivery === 'uncertain') return { text: `${reason}，请求可能已送达并计费。` };
      if (result.errorClass === 'response_parse') return { text: '这次没有得到有效的推荐结果。' };
      if (result.errorClass === 'server') return { text: SERVICE_UNAVAILABLE };
      return { text: `${reason}，没有得到推荐。` };
    }
  }
}
