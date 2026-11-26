import { useEffect, useRef, useState } from 'react';
import type { AccountState } from '../../application/accounts/session.ts';
import type { CloudSyncController, CloudSyncStatus } from '../../application/cloudSync.ts';
import { SettingsGroup, SettingsItem, SettingsLayout, SettingsNote } from './SettingsList.tsx';

const PHASE_LABELS: Record<CloudSyncStatus['phase'], string> = {
  consent_required: '待授权', disabled: '未开启', syncing: '同步中', idle: '已同步', offline: '离线',
  backoff: '稍后自动重试', reset_pending: '正在处理云端变更', error: '有记录未同步',
};

export function useSyncStatus(sync?: CloudSyncController, accountPhase?: AccountState['phase']) {
  const [status, setStatus] = useState<CloudSyncStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!sync) return;
    let active = true;
    const read = async () => {
      try {
        const next = await sync.getStatus();
        if (active) { setStatus(next); setUnavailable(false); }
      } catch {
        if (active) setUnavailable(true);
      }
    };
    void read();
    const timer = setInterval(read, 3_000);
    return () => { active = false; clearInterval(timer); };
  }, [sync]);
  const needsLogin = accountPhase === 'reauth' || accountPhase === 'offline' || status?.lastError === 'reauth';
  const label = needsLogin ? '需重新登录' : !sync ? '未开启' : unavailable ? '读取失败' : !status ? '读取中'
    : status.phase === 'idle' && status.pending > 0 ? `${status.pending} 项待同步` : PHASE_LABELS[status.phase];
  return { status, label, needsLogin, update: setStatus };
}

export function SyncSettingsScreen({ sync, accountPhase, onBack, onLogin }: {
  sync?: CloudSyncController; accountPhase?: AccountState['phase']; onBack: () => void; onLogin?: () => void;
}) {
  const { status, label, needsLogin, update } = useSyncStatus(sync, accountPhase);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const needsConsent = status?.phase === 'disabled' || status?.phase === 'consent_required';
  const run = async () => {
    if (!sync || !status || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      if (needsConsent) await sync.grantConsent();
      await sync.runNow();
      update(await sync.getStatus());
    } catch {
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const action = needsLogin && onLogin ? <SettingsItem label="联网重新登录" icon="person" onPress={onLogin} />
    : !needsLogin && status && status.phase !== 'syncing' && status.phase !== 'reset_pending' ? (
      <SettingsItem label={needsConsent ? '同意并开启同步' : '立即同步'} icon="retry" chevron={false} busy={busy}
        onPress={() => { void run(); }} />
    ) : null;
  return <SettingsLayout title="云同步" onBack={onBack}>
    <SettingsGroup>
      <SettingsItem label="同步状态" icon="retry" value={busy ? '同步中' : label} divider={!!action} />
      {action}
    </SettingsGroup>
    {needsConsent && !needsLogin ? <SettingsNote>开启后，餐食记录、健康档案、营养目标和体重历史将在同账号设备间同步。原始照片留在本机。</SettingsNote> : null}
    {failed ? <SettingsNote error>同步未完成，请重试。</SettingsNote> : null}
  </SettingsLayout>;
}
