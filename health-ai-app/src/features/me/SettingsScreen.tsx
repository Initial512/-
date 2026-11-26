import { useRef, useState } from 'react';
import type { MeRow } from '../../config/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import type { CloudSyncController } from '../../application/cloudSync.ts';
import type { AccountState } from '../../application/accounts/session.ts';
import type { IconName } from '../../ui/moonlight/Icon.tsx';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { APP_VERSION } from '../../config/appMetadata.ts';
import { SettingsGroup, SettingsItem, SettingsLayout } from './SettingsList.tsx';
import { useSyncStatus } from './SyncSettingsScreen.tsx';

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = {
  none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停',
  awaiting_resume: '等待确认', loading: '读取中', error: '读取失败',
};
const LABELS: Record<MeRow, string> = {
  aiKey: 'AI 与 Key', health: '健康档案与目标', privacy: '隐私政策', terms: '用户协议',
  permissions: '权限说明', about: '关于轻食记', internal: '内部诊断',
};
const ICONS: Record<MeRow, IconName> = {
  aiKey: 'key', health: 'person', privacy: 'shield', terms: 'document', permissions: 'details',
  about: 'details', internal: 'settings',
};

export function SettingsScreen({ rows, keyStatus, onBack, onOpen, onOpenGeneral, sync, managed = false,
  accountEmail, accountPhase, onOpenAccount, onOpenSync, onSignOut }: {
  rows: MeRow[]; keyStatus: KeyStatusKind | 'loading' | 'error';
  onBack: () => void; onOpen: (row: MeRow) => void; onOpenGeneral?: () => void;
  sync?: CloudSyncController; managed?: boolean; accountEmail?: string | null; accountPhase?: AccountState['phase'];
  onOpenAccount?: () => void; onOpenSync?: () => void; onSignOut?: () => Promise<void>;
}) {
  const syncStatus = useSyncStatus(sync, accountPhase);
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
  const item = (row: MeRow, divider = false, value?: string) => <SettingsItem
    label={LABELS[row]} icon={ICONS[row]} divider={divider} value={value} onPress={() => onOpen(row)} />;
  return <SettingsLayout title="设置" onBack={onBack} backLabel="返回我的">
    {managed ? <SettingsGroup title="账号">
      <SettingsItem label="账号邮箱" icon="mail" value={accountEmail ?? '—'} summary divider />
      <SettingsItem label="账号与安全" icon="shield" onPress={onOpenAccount} divider={!!onOpenSync} />
      {onOpenSync ? <SettingsItem label="云同步" icon="retry" value={syncStatus.label} onPress={onOpenSync} /> : null}
    </SettingsGroup> : null}
    {onOpenGeneral || (!managed && rows.includes('aiKey')) ? <SettingsGroup title="通用">
      {onOpenGeneral ? <SettingsItem label="清除缓存" icon="storage" divider={!managed && rows.includes('aiKey')} onPress={onOpenGeneral} /> : null}
      {!managed && rows.includes('aiKey') ? item('aiKey', false, KEY_STATUS_TEXT[keyStatus]) : null}
    </SettingsGroup> : null}
    <SettingsGroup title="隐私与权限">
      {item('privacy', true)}{item('terms', true)}{item('permissions')}
    </SettingsGroup>
    {rows.includes('internal') ? <SettingsGroup title="开发">{item('internal', false, '内部测试版')}</SettingsGroup> : null}
    {rows.includes('about') ? <SettingsGroup title="关于">{item('about', false, APP_VERSION)}</SettingsGroup> : null}
    {onSignOut ? <SettingsGroup>
      <SettingsItem label="退出登录" icon="logout" emphasis chevron={false} busy={signingOut}
        onPress={() => { setError(null); setConfirming(true); }} />
    </SettingsGroup> : null}
    <ConfirmDialog visible={confirming} title="退出登录？" paragraphs={['本机记录会保留。切换账号后仅显示该账号的数据。']}
      cancelLabel="取消" confirmLabel="确认退出" busy={signingOut} error={error}
      onCancel={() => setConfirming(false)} onConfirm={() => { void signOut(); }} />
  </SettingsLayout>;
}
