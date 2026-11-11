/**
 * 食谱 AI 面板的文案：常驻的发送说明，以及各种无法推荐的原因。纯函数。
 */
import { keyFailureText } from '../../application/keySetup.ts';
import type { RecipeAskResult } from '../../application/recipeAssistant.ts';

/** 输入框上方常驻显示；改动内容时同步更新 application/recipeAssistant.ts 的 RECIPE_NOTICE_VERSION。 */
export const RECIPE_SEND_NOTICE = '点「发送」即授权本次请求：你的输入、本次对话，以及食谱库的名称、类别和原料文字会发给 DeepSeek，每次发送都可能产生费用。不发送图片、健康档案和饮食记录；失败不会自动重试。';
export const RECIPE_ASSISTANT_HINT = '说说想吃什么或手边有什么，例如「有鸡蛋和番茄，想做个快手菜」。每次最多推荐 3 道食谱库里的做法，可以继续追问。';
export const RECIPE_NO_KEY_TEXT = '还没有配置 DeepSeek Key，暂时不能使用 AI 推荐。搜索和浏览食谱不受影响。';

export interface AssistantNotice { text: string; action?: 'aiKey' }

export function describeAskFailure(result: Exclude<RecipeAskResult, { kind: 'ok' }>): AssistantNotice {
  switch (result.kind) {
    case 'no_key': return { text: RECIPE_NO_KEY_TEXT, action: 'aiKey' };
    case 'key_paused': return { text: 'DeepSeek Key 还没有验证或已暂停使用，请求没有发出。请到 AI 密钥页面处理后再试。', action: 'aiKey' };
    case 'offline': return { text: '当前没有网络，请求没有发出，也没有产生费用。联网后可以重新发送。' };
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
