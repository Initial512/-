import type { MealStatusView } from './mealStatus.ts';
import type { ProgressStep } from '../../ui/oura/premium/StepProgress.tsx';

export interface RecognitionStatusInput {
  jobState?: string | null;
  mealStatus?: string | null;
  consentState?: string | null;
  consentMatches: boolean;
  remainingRequests?: number | null;
  hasKey: boolean | null;
  paused: boolean;
  counted?: boolean;
  appendReviewPending?: boolean;
  fallback?: MealStatusView;
}

/** 仅表达已读取的任务与授权状态，不估算时间或百分比。 */
export function recognitionStatus(i: RecognitionStatusInput) {
  const state = i.jobState ?? i.mealStatus;
  const waiting = ['local_saved', 'queued', 'retry_wait'].includes(state ?? '');
  let title: string;
  let detail = '';
  if (!state) title = '正在读取识别任务';
  else if (state === 'cancelled' || i.mealStatus === 'cancelled') title = '任务已取消';
  else if (i.consentState === 'delivery_uncertain') {
    title = '请求送达状态不明';
    detail = '上次请求可能已送达，继续识别可能重复收费，请重新确认。';
  } else if (state === 'processing') title = '正在识别';
  else if (waiting && i.hasKey === null) title = 'AI 状态暂不可用';
  else if (waiting && !i.hasKey) title = '等待设置 AI Key';
  else if (waiting && i.paused) title = '识别已暂停';
  else if (waiting && (i.consentState !== 'granted' || !i.consentMatches || i.remainingRequests === 0)) {
    title = '等待确认识别费用';
    detail = i.remainingRequests === 0 ? '已用完允许的请求次数，请重新确认。' : '这张照片尚未确认当前 Key 的费用，不会自动发送。';
  } else if (state === 'retry_wait') title = '等待重试';
  else if (waiting) title = '排队等待识别';
  else if (state === 'failed_final') { title = '识别未完成'; detail = '可重试识别，重试前需重新确认费用。'; }
  else if (state === 'completed' && i.appendReviewPending) title = '识别完成，新增食物待确认';
  else title = i.fallback?.headline ?? (state === 'completed' ? '识别完成' : '任务状态暂不可用');
  const steps: ProgressStep[] = [{ key: 'saved', label: '照片已保存', state: 'done' }];
  const authorized = i.consentState === 'granted' && i.consentMatches && i.remainingRequests !== 0;
  const active = i.consentState !== 'delivery_uncertain' && (state === 'processing' || (waiting && i.hasKey === true && !i.paused && authorized));
  steps.push({ key: 'job', label: title, state: state === 'completed' ? 'done' : active ? 'active' : 'pending', note: detail || i.fallback?.detail });
  return {
    title, steps,
    intake: i.counted ? state === 'completed' ? '已计入摄入估算。' : '已保留原有摄入估算，本次结果尚未更新。' : '照片已保存不代表已计入摄入。',
  };
}
