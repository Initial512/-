import { useEffect, useRef, useState } from 'react';
import { Platform, Switch } from 'react-native';
import type { AccountState } from '../../application/accounts/session.ts';
import type { CloudSyncController, CloudSyncStatus } from '../../application/cloudSync.ts';
import { colors } from '../../ui/qingshi/index.tsx';
import { backgroundWashTop } from '../../ui/qingshi/Texture.tsx';
import { CloudSyncConsentDialog } from '../accounts/CloudSyncConsentDialog.tsx';
import { SettingsGroup, SettingsItem, SettingsLayout, SettingsNote } from './SettingsList.tsx';

const PHASE_LABELS: Record<CloudSyncStatus['phase'], string> = {
  consent_required: '未授权', disabled: '未开启', syncing: '同步中', idle: '已同步', offline: '离线',
  backoff: '稍后自动重试', reset_pending: '正在处理云端变更', error: '有记录未同步',
};
const REVOCATION_NOTE = '关闭会撤回账号授权，已有数据会保留。';
type StatusRead = { value: Promise<CloudSyncStatus>; actionRevision: number };
type StatusState = { actionRevision: number; actionStatus?: CloudSyncStatus; read?: StatusRead };
const statusStates = new WeakMap<CloudSyncController, StatusState>();

function statusState(sync: CloudSyncController): StatusState {
  let state = statusStates.get(sync);
  if (!state) { state = { actionRevision: 0 }; statusStates.set(sync, state); }
  return state;
}

function readStatus(sync: CloudSyncController): StatusRead {
  const state = statusState(sync);
  if (state.read) return state.read;
  const read = { value: sync.getStatus(), actionRevision: state.actionRevision };
  state.read = read;
  const clear = () => { if (state.read === read) state.read = undefined; };
  void read.value.then(clear, clear);
  return read;
}

function publishActionStatus(sync: CloudSyncController, next: CloudSyncStatus): number {
  const state = statusState(sync);
  state.actionRevision++;
  state.actionStatus = next;
  return state.actionRevision;
}

export function useSyncStatus(sync?: CloudSyncController, accountPhase?: AccountState['phase'], online?: boolean | null, active = true) {
  const [status, setStatus] = useState<CloudSyncStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const revision = useRef(0);
  const appliedAction = useRef<{ sync?: CloudSyncController; revision: number }>({ revision: 0 });
  useEffect(() => {
    if (!sync || !active) return;
    const shared = statusState(sync);
    if (shared.actionStatus && (appliedAction.current.sync !== sync || appliedAction.current.revision !== shared.actionRevision)) {
      appliedAction.current = { sync, revision: shared.actionRevision };
      setStatus(shared.actionStatus);
      setUnavailable(false);
    }
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      const request = ++revision.current;
      let pending: StatusRead | undefined;
      try {
        pending = readStatus(sync);
        const next = await pending.value;
        if (current && request === revision.current && pending.actionRevision === statusState(sync).actionRevision) { setStatus(next); setUnavailable(false); }
      } catch {
        if (current && request === revision.current && (!pending || pending.actionRevision === statusState(sync).actionRevision)) setUnavailable(true);
      } finally {
        if (current) timer = setTimeout(read, 3_000);
      }
    };
    void read();
    return () => { current = false; if (timer) clearTimeout(timer); };
  }, [sync, active]);
  const needsLogin = accountPhase === 'reauth' || status?.lastError === 'reauth';
  const isOffline = !needsLogin && (online === false || accountPhase === 'offline' || status?.phase === 'offline');
  const consentUnchecked = status?.consentChecked === false;
  const label = needsLogin ? '需重新登录' : !sync ? '未开启' : unavailable ? '读取失败' : !status ? '读取中'
    : consentUnchecked ? isOffline ? '离线' : status.lastError ? '同步暂不可用' : '正在检查授权'
    : status.phase === 'consent_required' && status.canRevokeConsent ? '仅旧设备授权'
    : status.phase === 'disabled' || status.phase === 'consent_required' || status.phase === 'error' || status.phase === 'reset_pending'
      ? PHASE_LABELS[status.phase]
    : status.phase === 'idle' && status.pending > 0 ? `${status.pending} 项待同步`
    : isOffline ? PHASE_LABELS.offline : status.phase === 'idle' && status.bootstrapComplete === false ? '待同步' : PHASE_LABELS[status.phase];
  const update = (next: CloudSyncStatus) => {
    revision.current++;
    if (sync) appliedAction.current = { sync, revision: publishActionStatus(sync, next) };
    setStatus(next);
    setUnavailable(false);
  };
  return { status, label, needsLogin, unavailable, isOffline, consentUnchecked, update };
}

export function SyncSettingsScreen({ sync, accountPhase, online, active = true, onBack }: {
  sync?: CloudSyncController; accountPhase?: AccountState['phase']; online?: boolean | null; active?: boolean;
  onBack: () => void;
}) {
  const { status, label, needsLogin, unavailable, isOffline, consentUnchecked, update } = useSyncStatus(sync, accountPhase, online, active);
  const [busy, setBusy] = useState<'sync' | 'revoke' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmEnable, setConfirmEnable] = useState(false);
  const lock = useRef(false);
  const needsConsent = status?.phase === 'consent_required';
  const syncDisabled = status?.phase === 'disabled';
  const resetting = status?.phase === 'reset_pending';
  const synchronizing = status?.phase === 'syncing';
  const syncAuthorized = !!status && !unavailable && !needsLogin && !consentUnchecked
    && !needsConsent && !syncDisabled && !resetting;
  const enabled = status?.consentActive === true || status?.canRevokeConsent === true;
  const canChangeConsent = status?.consentChecked === true && !unavailable && !needsLogin && !isOffline && !resetting;
  const consentDisabled = !sync || !canChangeConsent || !!busy || confirmEnable;
  const perform = async (action: 'sync' | 'revoke') => {
    if (!sync || lock.current) return;
    lock.current = true;
    setBusy(action);
    setError(null);
    try {
      if (action === 'sync') await sync.runNow('manual');
      else await sync.revokeConsent();
      update(await sync.getStatus());
    } catch {
      setError(action === 'sync' ? '同步未完成，请重试。' : '关闭云同步未完成，请重试。');
    } finally {
      lock.current = false;
      setBusy(null);
    }
  };
  const note = !status || unavailable ? null
    : needsLogin ? '请在「账号与安全」重新登录。'
    : isOffline && syncAuthorized ? '恢复联网后会继续同步。'
    : status.consentActive && status.photoConsentActive === false ? '当前授权仅涵盖健康记录。' : null;
  return <SettingsLayout title="云同步" onBack={onBack} backLabel="返回通用设置">
    <SettingsGroup>
      <SettingsItem label="同步状态" icon="retry" value={busy === 'sync' ? '同步中' : label} detail={note ?? undefined} divider />
      <SettingsItem label="立即同步" icon="retry" chevron={false} busy={busy === 'sync'}
        disabled={!syncAuthorized || synchronizing || isOffline || busy === 'revoke'} divider onPress={() => { void perform('sync'); }} />
      <SettingsItem label="开启云同步" icon="shield" detail={REVOCATION_NOTE}
        accessory={<Switch accessibilityRole="switch" accessibilityLabel="开启云同步" accessibilityHint={REVOCATION_NOTE}
        value={enabled} disabled={consentDisabled} accessibilityState={{ checked: enabled, disabled: consentDisabled, busy: busy === 'revoke' }}
        trackColor={{ true: backgroundWashTop, false: colors.disabled }} thumbColor={colors.surface}
        {...Platform.select({ web: { activeThumbColor: colors.surface } })} hitSlop={10} onValueChange={next => {
          if (consentDisabled || lock.current || next === enabled) return;
          if (next) {
            sync?.dismissConsentPrompt();
            setError(null);
            setConfirmEnable(true);
          }
          else void perform('revoke');
        }} />} />
    </SettingsGroup>
    {error ? <SettingsNote error>{error}</SettingsNote> : null}
    {sync && confirmEnable ? <CloudSyncConsentDialog sync={sync} onDecision={async accepted => {
      if (accepted) await sync.getStatus().then(update).catch(() => undefined);
      setConfirmEnable(false);
    }} /> : null}
  </SettingsLayout>;
}
