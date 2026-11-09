import { useRef, useState } from 'react';
import type { MealDetailView } from '../../application/mealDetail.ts';
import { ConfirmDialog, PillButton } from '../../ui/moonlight/Page.tsx';
import { RecognitionProgressScreen } from './RecognitionProgressScreen.tsx';


type Record = NonNullable<MealDetailView['record']>;

export function AppendRecognitionScreen({ record, photoUri, loading, error, consentMatches, hasKey, paused, onBack, onReload, onAiKey, onAuthorize }: {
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
  return <RecognitionProgressScreen title="新增照片识别" photoUri={photoUri} photoLabel="本次新增照片"
    recognition={{ jobState: record?.job_state, mealStatus: record?.meal_status, consentState: record?.consent_state,
      consentMatches, remainingRequests: record?.remaining_requests, hasKey, paused,
      appendReviewPending: record?.append_review_status === 'pending' }}
    status={error ?? (!loading && !record ? '这张新增照片的任务已不可用' : undefined)}
    error={!!error || (!loading && !record)}
    placement={record ? `${record.statistics_date} · ${record.meal_type ?? ''}` : undefined}
    returnLabel="返回餐食详情" onReturn={onBack}>
    {error ? <PillButton label="重新读取" onPress={onReload} /> : null}
    {canAuthorize && hasKey && !paused ? <PillButton variant="primary" label="确认费用并识别" onPress={() => { setFailure(null); setConfirm(true); }} /> : null}
    {(waiting || state === 'failed_final') && hasKey !== null && (!hasKey || paused) ? <PillButton label="去设置 AI Key" onPress={onAiKey} /> : null}
    <ConfirmDialog visible={confirm} title="重新识别这份餐食？"
      paragraphs={[uncertain ? '上次请求可能已送达，继续识别可能重复收费。' : '将发送这张新增照片，首次请求及最多两次自动重试都可能收费。']}
      cancelLabel="暂不重试" confirmLabel="重新识别" busy={busy} error={failure} onCancel={() => setConfirm(false)}
      onConfirm={() => {
        if (lock.current) return;
        lock.current = true; setBusy(true); setFailure(null);
        void onAuthorize().then(() => setConfirm(false)).catch(() => setFailure('授权未完成，请检查 AI Key 后再试。'))
          .finally(() => { lock.current = false; setBusy(false); });
      }} />
  </RecognitionProgressScreen>;
}
