import { useEffect, useRef, useState } from 'react';
import type { AccountState } from '../../application/accounts/session.ts';
import type { CloudSyncController, CloudSyncStatus } from '../../application/cloudSync.ts';
import type { MealPhotoCloud } from '../../application/mealPhotoCloud.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { SettingsGroup, SettingsItem, SettingsLayout, SettingsNote } from './SettingsList.tsx';

const PHASE_LABELS: Record<CloudSyncStatus['phase'], string> = {
  consent_required: '待授权', disabled: '未开启', syncing: '同步中', idle: '已同步', offline: '离线',
  backoff: '稍后自动重试', reset_pending: '正在处理云端变更', error: '有记录未同步',
};

export function useSyncStatus(sync?: CloudSyncController, accountPhase?: AccountState['phase'], online?: boolean | null) {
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
  const needsLogin = accountPhase === 'reauth' || status?.lastError === 'reauth';
  const isOffline = !needsLogin && (online === false || accountPhase === 'offline');
  const label = needsLogin ? '需重新登录' : !sync ? '未开启' : unavailable ? '读取失败' : !status ? '读取中'
    : status.phase === 'disabled' || status.phase === 'consent_required' || status.phase === 'error' || status.phase === 'reset_pending'
      ? PHASE_LABELS[status.phase]
    : status.phase === 'idle' && status.pending > 0 ? `${status.pending} 项待同步`
    : isOffline ? PHASE_LABELS.offline : PHASE_LABELS[status.phase];
  return { status, label, needsLogin, update: setStatus };
}

export function SyncSettingsScreen({ sync, photoCloud, accountPhase, online, onBack, onLogin }: {
  sync?: CloudSyncController; photoCloud?: MealPhotoCloud; accountPhase?: AccountState['phase']; online?: boolean | null; onBack: () => void; onLogin?: () => void;
}) {
  const { status, label, needsLogin, update } = useSyncStatus(sync, accountPhase, online);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const photoLock = useRef(false);
  const [photoEnabled, setPhotoEnabled] = useState<boolean | null>(null);
  const [photoConfirm, setPhotoConfirm] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  useEffect(() => {
    if (!photoCloud) return;
    let active = true;
    void photoCloud.hasConsent().then(enabled => { if (active) setPhotoEnabled(enabled); }).catch(() => undefined);
    return () => { active = false; };
  }, [photoCloud, status?.phase]);
  const grantPhoto = async () => {
    if (!photoCloud || photoLock.current) return;
    photoLock.current = true;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      await photoCloud.grantConsent();
      setPhotoEnabled(true);
      setPhotoConfirm(false);
    } catch {
      setPhotoError('暂时无法开启。请联网并在「账号与安全」确认最新隐私政策。');
    } finally {
      photoLock.current = false;
      setPhotoBusy(false);
    }
  };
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
    {needsConsent && !needsLogin ? <SettingsNote>开启后，餐食记录、健康档案、营养目标和体重历史将在同账号设备间同步。照片原图的云备份另行授权。</SettingsNote> : null}
    {photoCloud ? <>
      <SettingsGroup>
        <SettingsItem label="餐食照片云备份" icon="photo"
          value={photoEnabled === null ? '读取中' : photoEnabled ? '已开启' : '未开启'}
          onPress={photoEnabled === false && !needsLogin && status?.phase === 'idle' ? () => setPhotoConfirm(true) : undefined} />
      </SettingsGroup>
      {photoEnabled === false && needsConsent ? <SettingsNote>开启健康记录云同步后，可单独授权照片云备份。</SettingsNote> : null}
      <ConfirmDialog visible={photoConfirm} title="允许餐食照片云备份？" busy={photoBusy} error={photoError}
        paragraphs={['允许本设备自动将授权后新保存的餐食照片上传到轻食记的加密私有存储。同一账号的设备可以下载查看，离线保存的照片会在联网后继续备份。', '此前保存的照片留在原设备。照片备份和恢复不调用 AI。删除餐食或照片后，删除会同步到服务器和同账号设备。']}
        cancelLabel="暂不开启" confirmLabel="允许备份"
        onCancel={() => { setPhotoConfirm(false); setPhotoError(null); }} onConfirm={() => { void grantPhoto(); }} />
    </> : null}
    {failed ? <SettingsNote error>同步未完成，请重试。</SettingsNote> : null}
  </SettingsLayout>;
}
