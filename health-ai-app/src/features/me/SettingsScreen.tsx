import { useRef, useState } from 'react';
import type { MeRow } from '../../config/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import type { CloudSyncController } from '../../application/cloudSync.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { APP_VERSION } from '../../config/appMetadata.ts';
import { SettingsGroup, SettingsItem, SettingsLayout } from './SettingsList.tsx';
import { useSyncStatus } from './SyncSettingsScreen.tsx';

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = {
  none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停',
  awaiting_resume: '等待确认', loading: '读取中', error: '读取失败',
};
export function SettingsScreen({ rows, keyStatus, onBack, onOpen, onOpenGeneral, sync, managed = false,
  accountEmail, accountPhase, online, onOpenAccount, onOpenSync, onSignOut }: {
  rows: MeRow[]; keyStatus: KeyStatusKind | 'loading' | 'error';
  onBack: () => void; onOpen: (row: MeRow) => void; onOpenGeneral?: () => void;
  sync?: CloudSyncController; managed?: boolean; accountEmail?: string | null; accountPhase?: AccountState['phase']; online?: boolean | null;
  onOpenAccount?: () => void; onOpenSync?: () => void; onSignOut?: () => Promise<void>;
}) {
  const syncStatus = useSyncStatus(sync, accountPhase, online);
  const [confirming, setConfirming] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signOutLock = useRef(false);
  const signOut = async () => {
    if (!onSignOut || signOutLock.current) return;
    signOutLock.current = true;
    setSigningOut(true);
    setError(null);
    try {
      await onSignOut();
      setConfirming(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '退出登录未完成，请重试');
    } finally {
      signOutLock.current = false;
      setSigningOut(false);
    }
  };
  return <SettingsLayout title="设置" onBack={onBack} backLabel="返回我的">
    {managed ? <SettingsGroup title="账号">
      <SettingsItem label="账号邮箱" icon="mail" value={accountEmail ?? '—'} summary divider />
      <SettingsItem label="账号与安全" icon="shield" onPress={onOpenAccount} divider={!!onOpenSync} />
      {onOpenSync ? <SettingsItem label="云同步" icon="retry" value={syncStatus.label} onPress={onOpenSync} /> : null}
    </SettingsGroup> : null}
    {onOpenGeneral || (!managed && rows.includes('aiKey')) ? <SettingsGroup>
      {onOpenGeneral ? <SettingsItem label="通用设置" icon="sliders" divider={!managed && rows.includes('aiKey')} onPress={onOpenGeneral} /> : null}
      {!managed && rows.includes('aiKey') ? <SettingsItem label="AI 与 Key" icon="key"
        value={KEY_STATUS_TEXT[keyStatus]} onPress={() => onOpen('aiKey')} /> : null}
    </SettingsGroup> : null}
    <SettingsGroup>
      <SettingsItem label="权限说明" icon="details" onPress={() => onOpen('permissions')} divider={managed && rows.includes('privacy')} />
      {managed && rows.includes('privacy') ? <SettingsItem label="隐私政策" icon="shield" onPress={() => onOpen('privacy')} /> : null}
    </SettingsGroup>
    {rows.includes('internal') ? <SettingsGroup title="开发">
      <SettingsItem label="内部诊断" icon="settings" value="内部测试版" onPress={() => onOpen('internal')} />
    </SettingsGroup> : null}
    {rows.includes('about') ? <SettingsGroup title="关于">
      <SettingsItem label="关于轻食记" icon="details" value={APP_VERSION} onPress={() => onOpen('about')} />
    </SettingsGroup> : null}
    {onSignOut ? <SettingsGroup>
      <SettingsItem label="退出登录" icon="logout" emphasis chevron={false} busy={signingOut}
        onPress={() => { setError(null); setConfirming(true); }} />
    </SettingsGroup> : null}
    <ConfirmDialog visible={confirming} title="退出登录？" paragraphs={['本机记录会保留。切换账号后仅显示该账号的数据。']}
      cancelLabel="取消" confirmLabel="确认退出" busy={signingOut} error={error}
      onCancel={() => setConfirming(false)} onConfirm={() => { void signOut(); }} />
  </SettingsLayout>;
}
