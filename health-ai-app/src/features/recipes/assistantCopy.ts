/**
 * 食谱 AI 面板的文案：各种无法推荐的原因。纯函数。
 * 发送内容与可能产生的费用只在隐私页说明，面板内不常驻显示。
 */
import { keyFailureText } from '../../application/keySetup.ts';
import type { RecipeAskResult } from '../../application/recipeAssistant.ts';

export const RECIPE_NO_KEY_TEXT = '还没有配置 DeepSeek Key，暂时不能使用 AI 推荐。搜索和浏览食谱不受影响。';

export interface AssistantNotice { text: string; action?: 'aiKey' }

export function describeAskFailure(result: Exclude<RecipeAskResult, { kind: 'ok' }>): AssistantNotice {
  switch (result.kind) {
    case 'sign_in': return { text: '请先登录轻食记，再使用 AI 推荐。' };
    case 'service_unavailable': return { text: '食谱推荐服务暂时不可用，请稍后重试。' };
    case 'quota': return { text: 'AI 推荐额度不足，请求没有提交。搜索和浏览食谱不受影响，请稍后再试。' };
    case 'rate_limited': return { text: '发送太频繁，请求没有提交，请稍后再试。' };
    case 'server_pending': return { text: '服务器暂时没有返回推荐结果。不会自动重发，需要的话请稍后重新发送。' };
    case 'no_key': return { text: RECIPE_NO_KEY_TEXT, action: 'aiKey' };
    case 'key_paused': return { text: 'DeepSeek Key 还没有验证或已暂停使用，请求没有发出。请到 AI 密钥页面处理后再试。', action: 'aiKey' };
    case 'offline': return { text: '当前没有网络，请求没有发出，也没有产生费用。联网后可以重新发送。' };
    case 'recognition_busy': return { text: '正在识别，请稍后' };
    case 'busy': return { text: '上一条还在处理中，请稍候。' };
    case 'unavailable': return { text: '现在无法发送，请求没有发出。请稍后再试。' };
    case 'failed': {
      const reason = keyFailureText(result.errorClass);
      if (result.delivery === 'not_sent') return { text: `${reason}，没有产生费用。` };
      if (result.keyPaused) return { text: `${reason}，没有得到推荐，AI 功能已暂停。请到 AI 密钥页面处理。`, action: 'aiKey' };
      if (result.delivery === 'uncertain') return { text: `${reason}，没有得到推荐。请求可能已经送达并计费；不会自动重试，需要的话请重新发送。` };
      if (result.errorClass === 'response_parse') return { text: 'AI 返回的内容无法使用，没有给出推荐。本次请求可能已计费；不会自动重试，需要的话请重新发送。' };
      return { text: `${reason}，没有得到推荐。不会自动重试，需要的话请重新发送。` };
    }
  }
}
