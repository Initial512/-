import { useRef, useState } from 'react';
import { AccountError } from '../../application/accounts/api.ts';
import type { CloudSyncController } from '../../application/cloudSync.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';

export function CloudSyncConsentDialog({ sync, onDecision }: {
  sync: CloudSyncController;
  onDecision: (enabled: boolean) => void | Promise<void>;
}) {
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
  return <ConfirmDialog visible compact title="开启云同步？"
    paragraphs={[]} busy={busy} error={error}
    cancelLabel="暂不开启" confirmLabel="同意并开启"
    onCancel={() => { if (!pending.current) void onDecision(false); }}
    onConfirm={() => { void enable(); }} />;
}
