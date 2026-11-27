import { useRef, useState } from 'react';
import { AccountError } from '../../application/accounts/api.ts';
import type { CloudSyncController } from '../../application/cloudSync.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';

export function CloudSyncConsentDialog({ sync, onDecision, rememberDecline = false }: {
  sync: CloudSyncController;
  onDecision: (enabled: boolean) => void | Promise<void>;
  rememberDecline?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const decide = async (enabled: boolean) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      if (enabled) await sync.grantConsent();
      else if (rememberDecline) await sync.dismissConsentPrompt();
      await onDecision(enabled);
    } catch (failure) {
      setError(failure instanceof AccountError && failure.code === 'photo_policy_required'
        ? '请先在「账号与安全」确认当前用户协议和隐私政策。'
        : enabled ? '暂时无法开启云同步，请稍后重试。' : '暂时无法保存选择，请重试。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return <ConfirmDialog visible title="开启云同步？" busy={busy} error={error}
    paragraphs={[
      '健康记录和新保存的餐食照片原图将加密传输并存储在中国香港，用于同步和换机恢复，从中国内地传输涉及个人信息出境。',
      '暂不开启仍可使用本机记录，可在「通用设置 → 云同步」中更改。',
    ]}
    cancelLabel="暂不开启" confirmLabel="同意并开启" onCancel={() => { void decide(false); }} onConfirm={() => { void decide(true); }} />;
}
