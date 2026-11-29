import { useRef, useState } from 'react';
import type { MeRow } from '../../config/featureFlags.ts';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { APP_VERSION } from '../../config/appMetadata.ts';
import { SettingsGroup, SettingsItem, SettingsLayout } from './SettingsList.tsx';

export function SettingsScreen({ rows, onBack, onOpen, onOpenGeneral, managed = false,
  accountEmail, onOpenAccount, onSignOut }: {
  rows: MeRow[];
  onBack: () => void; onOpen: (row: MeRow) => void; onOpenGeneral?: () => void;
  managed?: boolean; accountEmail?: string | null;
  onOpenAccount?: () => void; onSignOut?: () => Promise<void>;
}) {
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
      <SettingsItem label="账号与安全" icon="shield" onPress={onOpenAccount} />
    </SettingsGroup> : null}
    {onOpenGeneral ? <SettingsGroup>
      <SettingsItem label="通用设置" icon="sliders" onPress={onOpenGeneral} />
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
