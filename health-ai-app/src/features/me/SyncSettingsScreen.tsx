import { useEffect, useRef, useState } from 'react';
import { Switch } from 'react-native';
import type { AccountState } from '../../application/accounts/session.ts';
import type { CloudSyncController, CloudSyncStatus } from '../../application/cloudSync.ts';
import type { MealPhotoCloud, PhotoBackupPreference } from '../../application/mealPhotoCloud.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import { SettingsGroup, SettingsItem, SettingsLayout, SettingsNote } from './SettingsList.tsx';

const PHASE_LABELS: Record<CloudSyncStatus['phase'], string> = {
  consent_required: '待授权', disabled: '未开启', syncing: '同步中', idle: '已同步', offline: '离线',
  backoff: '稍后自动重试', reset_pending: '正在处理云端变更', error: '有记录未同步',
};

export function useSyncStatus(sync?: CloudSyncController, accountPhase?: AccountState['phase'], online?: boolean | null) {
  const [status, setStatus] = useState<CloudSyncStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const revision = useRef(0);
  useEffect(() => {
    if (!sync) return;
    let active = true;
    const read = async () => {
      const request = ++revision.current;
      try {
        const next = await sync.getStatus();
        if (active && request === revision.current) { setStatus(next); setUnavailable(false); }
      } catch {
        if (active && request === revision.current) setUnavailable(true);
      }
    };
    void read();
    const timer = setInterval(read, 3_000);
    return () => { active = false; clearInterval(timer); };
  }, [sync]);
  const needsLogin = accountPhase === 'reauth' || status?.lastError === 'reauth';
  const isOffline = !needsLogin && (online === false || accountPhase === 'offline' || status?.phase === 'offline');
  const consentUnchecked = status?.consentChecked === false;
  const label = needsLogin ? '需重新登录' : !sync ? '未开启' : unavailable ? '读取失败' : !status ? '读取中'
    : consentUnchecked ? isOffline ? '离线' : status.lastError ? '同步暂不可用' : '正在检查授权'
    : status.phase === 'disabled' || status.phase === 'consent_required' || status.phase === 'error' || status.phase === 'reset_pending'
      ? PHASE_LABELS[status.phase]
    : status.phase === 'idle' && status.pending > 0 ? `${status.pending} 项待同步`
    : isOffline ? PHASE_LABELS.offline : status.phase === 'idle' && status.bootstrapComplete === false ? '待同步' : PHASE_LABELS[status.phase];
  const update = (next: CloudSyncStatus) => { revision.current++; setStatus(next); setUnavailable(false); };
  return { status, label, needsLogin, unavailable, isOffline, consentUnchecked, update };
}

export function SyncSettingsScreen({ sync, photoCloud, accountPhase, online, onBack }: {
  sync?: CloudSyncController; photoCloud?: MealPhotoCloud; accountPhase?: AccountState['phase']; online?: boolean | null;
  onBack: () => void;
}) {
  const { status, label, needsLogin, unavailable, isOffline, consentUnchecked, update } = useSyncStatus(sync, accountPhase, online);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const photoLock = useRef(false);
  const [photoPreference, setPhotoPreference] = useState<PhotoBackupPreference | null>(null);
  const [photoConfirm, setPhotoConfirm] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  useEffect(() => {
    if (!photoCloud) return;
    let active = true;
    void photoCloud.getBackupPreference().then(preference => { if (active) setPhotoPreference(preference); }).catch(() => {
      if (active) { setPhotoPreference(null); setPhotoError('暂时无法读取照片备份状态，请返回后重试。'); }
    });
    return () => { active = false; };
  }, [photoCloud]);
  const changePhotoBackup = async (enabled: boolean, authorize = false) => {
    if (!photoCloud || photoLock.current) return;
    photoLock.current = true;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      if (authorize) await photoCloud.grantConsent();
      else await photoCloud.setBackupEnabled(enabled);
      setPhotoPreference(enabled ? 'enabled' : 'paused');
      setPhotoConfirm(false);
    } catch {
      setPhotoError(authorize ? '暂时无法开启照片备份，请检查网络和同步状态后重试。' : '未能更改照片备份设置，请重试。');
    } finally {
      photoLock.current = false;
      setPhotoBusy(false);
    }
  };
  const needsConsent = status?.phase === 'consent_required';
  const syncDisabled = status?.phase === 'disabled';
  const resetting = status?.phase === 'reset_pending';
  const synchronizing = status?.phase === 'syncing';
  const syncAuthorized = !!status && !unavailable && !needsLogin && !consentUnchecked
    && !needsConsent && !syncDisabled && !resetting;
  const photoEnabled = syncAuthorized && photoPreference === 'enabled';
  const canEnablePhoto = syncAuthorized && (photoPreference === 'paused'
    || (status.phase === 'idle' && status.bootstrapComplete !== false && !isOffline));
  const confirmingPhoto = photoConfirm && syncAuthorized;
  if (photoConfirm && !syncAuthorized) setPhotoConfirm(false);
  const photoToggleDisabled = photoPreference === null || photoBusy || confirmingPhoto || (!photoEnabled && !canEnablePhoto);
  const run = async () => {
    if (!sync || !status || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await sync.runNow();
      update(await sync.getStatus());
    } catch {
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const note = !status || unavailable ? null
    : needsLogin ? '请在「账号与安全」重新登录。'
    : !consentUnchecked && needsConsent ? '可在「设置 → 隐私政策」开启健康记录同步。'
    : isOffline && syncAuthorized ? '恢复联网后会继续同步。' : null;
  return <SettingsLayout title="云同步" onBack={onBack}>
    <SettingsGroup>
      <SettingsItem label="同步状态" icon="retry" value={busy ? '同步中' : label} detail={note ?? undefined} divider />
      <SettingsItem label="立即同步" icon="retry" chevron={false} busy={busy}
        disabled={!syncAuthorized || synchronizing || isOffline} onPress={() => { void run(); }} />
    </SettingsGroup>
    {photoCloud ? <>
      <SettingsGroup>
        <SettingsItem label="餐食照片云备份" icon="photo"
          detail={!syncAuthorized && photoPreference === 'enabled' ? '健康记录同步可用后继续备份。' : undefined}
          busy={photoBusy} accessory={<Switch accessibilityLabel="餐食照片云备份"
            trackColor={{ false: colors.control, true: colors.action }} ios_backgroundColor={colors.control} thumbColor={colors.surface}
            value={photoEnabled} disabled={photoToggleDisabled}
            accessibilityState={{ checked: photoEnabled, disabled: photoToggleDisabled }}
            onValueChange={enabled => {
              setPhotoError(null);
              if (enabled && photoPreference === 'unasked') setPhotoConfirm(true);
              else void changePhotoBackup(enabled);
            }} />} />
      </SettingsGroup>
      <ConfirmDialog visible={confirmingPhoto} title="允许餐食照片云备份？" busy={photoBusy} error={photoError}
        paragraphs={['开启后，本设备新保存的餐食照片会备份至香港，同一账号的设备可以下载。此前保存的照片留在原设备。']}
        cancelLabel="暂不开启" confirmLabel="允许备份"
        onCancel={() => { setPhotoConfirm(false); setPhotoError(null); }} onConfirm={() => { void changePhotoBackup(true, true); }} />
      {!confirmingPhoto && photoError ? <SettingsNote error>{photoError}</SettingsNote> : null}
    </> : null}
    {failed ? <SettingsNote error>同步未完成，请重试。</SettingsNote> : null}
  </SettingsLayout>;
}
