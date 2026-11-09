import { useRef, useState } from 'react';
import type { MealDetailView } from '../../application/mealDetail.ts';
import { ConfirmDialog, PillButton } from '../../ui/moonlight/Page.tsx';
import { RecognitionProgressScreen } from './RecognitionProgressScreen.tsx';
import { errorCopy } from './presentation.ts';
import { appendConsentText } from './consentCopy.ts';

type Record = NonNullable<MealDetailView['record']>;

export function AppendRecognitionScreen({ record, photoUri, loading, error, consentMatches, hasKey, paused, online, onBack, onReload, onAiKey, onAuthorize }: {
  record: Record | null; photoUri: string | null; loading: boolean; error: string | null; consentMatches: boolean;
  hasKey: boolean | null; paused: boolean; online: boolean | null; onBack: () => void; onReload: () => void; onAiKey: () => void;
  onAuthorize: () => Promise<void>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const lock = useRef(false);
  const state = record?.job_state;
  const uncertain = record?.consent_state === 'delivery_uncertain';
  const authorized = consentMatches && record?.consent_state === 'granted' && (record.remaining_requests ?? 0) > 0;
  const waiting = state === 'queued' || state === 'retry_wait';
  const canAuthorize = state === 'failed_final' || (waiting && !authorized);
  const status = error || (loading ? '正在读取识别任务' : !record ? '这张新增照片的任务已不可用'
    : state === 'completed' ? record.append_review_status === 'pending' ? '识别完成，新增食物待确认' : '识别完成'
    : state === 'failed_final' ? errorCopy(record.last_error_class)
    : uncertain ? '上次请求可能已送达，请确认费用后再试'
    : state === 'processing' ? 'AI 正在识别这张照片'
    : !hasKey || paused ? '等待设置或恢复 AI Key'
    : !authorized ? '等待确认识别费用'
    : online === false ? '等待网络恢复' : state === 'retry_wait' ? '等待重试' : '等待识别');
  return <RecognitionProgressScreen title="新增照片识别" photoUri={photoUri} photoLabel="本次新增照片"
    status={status} detail={record ? photoUri ? '照片已保存到这餐；确认费用前不会发送 AI 请求。' : '新增照片暂不可查看' : undefined}
    busy={!error && (loading || state === 'processing')} error={!!error || state === 'failed_final'}
    returnLabel="返回餐食详情" onReturn={onBack}>
    {error ? <PillButton label="重新读取" onPress={onReload} /> : null}
    {canAuthorize && hasKey && !paused ? <PillButton variant="primary" label="确认费用并识别" onPress={() => { setFailure(null); setConfirm(true); }} /> : null}
    {(waiting || state === 'failed_final') && hasKey !== null && (!hasKey || paused) ? <PillButton label="去设置 AI Key" onPress={onAiKey} /> : null}
    <ConfirmDialog visible={confirm} title="重新识别这份餐食？"
      paragraphs={[appendConsentText(undefined, uncertain)]}
      cancelLabel="暂不重试" confirmLabel="重新识别" busy={busy} error={failure} onCancel={() => setConfirm(false)}
      onConfirm={() => {
        if (lock.current) return;
        lock.current = true; setBusy(true); setFailure(null);
        void onAuthorize().then(() => setConfirm(false)).catch(() => setFailure('授权未完成，请检查 AI Key 后再试。'))
          .finally(() => { lock.current = false; setBusy(false); });
      }} />
  </RecognitionProgressScreen>;
}
