/**
 * F-01（W1-01）：把一餐的「照片 / AI / 营养」三件事分开判断。纯函数，不读库、不发请求、不生成营养。
 *
 * 规则（DESIGN v0.6 数据契约、IA §5、VISUAL_SPEC §7）：
 * - 任务 completed 只表示 AI 请求技术上完成，不等于识别可靠，更不等于已有营养值。
 * - 模型标了 unreliable_image：写「无法可靠识别」，不写「食物已识别」，不计入。
 * - 旧记录没有可靠营养快照：提示可以重新识别，不写 0。
 * - 等待、识别中、重试、失败、需要确认：都「暂不计入」。
 */
import { NO_RECOGNITION, summarizeRecognition, type RecognitionQuality, type RecognitionSummary } from '../../application/recognitionResult.ts';

export { NO_RECOGNITION, summarizeRecognition, type RecognitionQuality, type RecognitionSummary };

export type MealStatusKind =
  | 'no_key' | 'paused' | 'queued' | 'processing' | 'retry_wait' | 'failed'
  | 'estimated' | 'recognized_unestimated' | 'needs_rerecognition' | 'no_food' | 'unreliable' | 'invalid' | 'cancelled';

export interface MealStatusInput {
  /** meals.status（M0 起镜像任务状态） */
  status: string;
  recognition: RecognitionSummary;
  /** 有可靠营养快照（已经过 aggregateDashboard 的校验） */
  hasNutrition: boolean;
  manualNutrition?: boolean;
  photoAvailable: boolean;
  hasKey: boolean | null;
  keyPaused: boolean;
  managed?: boolean;
  /** 最新 AI 任务状态；餐食有旧快照时它可能与 meals.status 不同。 */
  jobState?: string | null;
}

export interface MealStatusView {
  kind: MealStatusKind;
  /** 照片状态（D1 面板顶部左侧） */
  photo: string;
  /** AI 状态（D1 面板顶部右侧） */
  ai: string;
  /** D1 大字；为 null 时显示营养数字 */
  headline: string | null;
  /** 大字下面一句 */
  detail: string;
  /** 首页最近一餐、记录行、读屏用的一句话 */
  line: string;
  /** 是否计入今日估算 */
  counted: boolean;
}

const WAITING = new Set(['local_saved', 'queued', 'retry_wait']);
const NOT_COUNTED = '此餐暂不计入';

export function describeMealStatus(i: MealStatusInput): MealStatusView {
  const photo = i.photoAvailable ? '照片已保存' : '照片不可用';
  const view = (kind: MealStatusKind, ai: string, headline: string | null, detail: string, line: string, counted = false): MealStatusView =>
    ({ kind, photo, ai, headline, detail, line, counted });

  if (i.hasNutrition && i.manualNutrition && i.status !== 'completed' && i.status !== 'cancelled') {
    return view('estimated', '手动记录', null, '已估算摄入', '已估算', true);
  }
  if (WAITING.has(i.status) && i.hasKey === null) return view('queued', 'AI 状态暂不可用', '等待识别', `照片已保存 · ${NOT_COUNTED}`, '照片已保存 · AI 状态暂不可用');
  if (WAITING.has(i.status) && !i.hasKey) return i.managed
    ? view('no_key', '等待登录', '登录后可识别', `登录后可识别 · ${NOT_COUNTED}`, '照片已保存 · 等待登录')
    : view('no_key', 'AI 未设置', '等待设置 AI Key', `等待设置 AI Key · ${NOT_COUNTED}`, '照片已保存 · 等待设置 AI Key');
  if (WAITING.has(i.status) && i.keyPaused) return view('paused', '识别已暂停', '识别已暂停',
    i.managed ? `请稍后重试 · ${NOT_COUNTED}` : `请在「AI 与 Key」检查 · ${NOT_COUNTED}`, '照片已保存 · 识别已暂停');
  switch (i.status) {
    case 'local_saved':
    case 'queued': return view('queued', '等待识别', '等待识别', `照片已保存 · ${NOT_COUNTED}`, '照片已保存 · 等待识别');
    case 'processing': return view('processing', '正在识别', '正在识别', `照片已保存 · ${NOT_COUNTED}`, '照片已保存 · 正在识别');
    case 'retry_wait': return view('retry_wait', '等待重试', '等待重试', `照片已保存 · ${NOT_COUNTED}`, '照片已保存 · 等待重试');
    case 'failed_final': return view('failed', '识别未完成', '识别未完成', '照片已保留', '识别未完成 · 照片已保留');
    case 'needs_confirmation': return view('needs_rerecognition', 'AI 已完成', '缺少营养估算', '这条旧记录缺少营养估算，暂不计入', '缺少营养估算');
    case 'cancelled': return view('cancelled', '已删除', '已删除', '这条记录已删除', '已删除');
    case 'completed': break;
    default: return view('queued', '等待识别', '等待识别', `照片已保存 · ${NOT_COUNTED}`, '照片已保存 · 等待识别');
  }
  // completed：营养快照由 aggregateDashboard 校验后才会出现，与今日合计同一来源。
  if (i.hasNutrition && ['queued', 'processing', 'retry_wait'].includes(i.jobState ?? '')) {
    return view('processing', '正在重新识别', null, '当前估算仍保留', '正在重新识别', true);
  }
  if (i.hasNutrition && i.jobState === 'failed_final') {
    return view('failed', '重新识别未完成', null, '已保留原估算', '重新识别未完成 · 已保留原估算', true);
  }
  if (i.hasNutrition) return view('estimated', 'AI 已完成', null, '已估算摄入', '已估算', true);
  if (i.recognition.quality === 'unreliable') return view('unreliable', 'AI 已完成', '无法可靠识别', '这张照片不足以估算 · 不计入今日估算', '无法可靠识别 · 不计入');
  if (i.recognition.quality !== 'reliable') return view('invalid', 'AI 已完成', '识别结果不可用', '识别结果无法读取 · 不计入今日估算', '识别结果不可用 · 不计入');
  if (i.recognition.unestimatedCount) return view('recognized_unestimated', 'AI 已完成', '已识别食物，营养未估算',
    '份量、个人摄入或营养依据不足 · 不计入今日估算', '已识别食物 · 营养未估算');
  if (i.recognition.candidateCount === 0) return view('no_food', 'AI 已完成', '没有识别出食物', '照片里没有可靠的食物线索 · 不计入今日估算', '没有识别出食物 · 不计入');
  return view('needs_rerecognition', 'AI 已完成', '缺少营养估算', '这条旧记录没有营养数据', '缺少营养估算');
}

/** 重新拍摄入口：不可靠或照片丢失时提示重新拍摄；是否可用由单图、无食物估算且无在途任务决定。 */
export function suggestsRetake(v: MealStatusView): boolean {
  return v.kind === 'unreliable' || v.kind === 'no_food' || v.kind === 'invalid' || v.photo === '照片不可用';
}
