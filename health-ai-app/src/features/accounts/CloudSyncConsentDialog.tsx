import { useRef, useState } from 'react';
import { AccountError } from '../../application/accounts/api.ts';
import type { CloudSyncController } from '../../application/cloudSync.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';

const disclosure = [
  '健康记录和新保存的餐食照片原图将加密传输并存储在中国香港，用于同步和换机恢复，从中国内地传输涉及个人信息出境。',
  '暂不开启仍可使用本机记录，可在「通用设置 → 云同步」中更改。',
];

export function CloudSyncConsentDialog({ sync, onDecision }: {
  sync: CloudSyncController;
  onDecision: (enabled: boolean) => void | Promise<void>;
}) {
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const enable = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await sync.grantConsent();
      await onDecision(true);
    } catch (failure) {
      setError(failure instanceof AccountError && failure.code === 'photo_policy_required'
        ? '请先在「账号与安全」确认当前用户协议和隐私政策。'
        : '暂时无法开启云同步，请稍后重试。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return <ConfirmDialog visible compact={reviewed} title={reviewed ? '开启云同步？' : '云同步与个人信息'}
    paragraphs={reviewed ? [] : disclosure} busy={busy} error={error}
    cancelLabel="暂不开启" confirmLabel={reviewed ? '同意并开启' : '继续'}
    onCancel={() => { if (!pending.current) void onDecision(false); }}
    onConfirm={() => { if (reviewed) void enable(); else setReviewed(true); }} />;
}
