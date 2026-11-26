import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MeRow } from '../../config/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import type { CloudSyncController, CloudSyncStatus } from '../../application/cloudSync.ts';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { Card, colors } from '../../ui/qingshi/index.tsx';
import { Icon, type IconName } from '../../ui/moonlight/Icon.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { APP_VERSION } from '../../config/appMetadata.ts';

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = { none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停', awaiting_resume: '等待确认', loading: '读取中', error: '读取失败' };

export function SettingsLayout({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  const inset = useSafeAreaInsets();
  return <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: inset.top }}>
    <BackgroundWash />
    <View style={s.header}>
      <SurfaceIconButton icon="back" label="返回我的" onPress={onBack} />
      <Text accessibilityRole="header" style={s.title}>设置</Text>
    </View>
    <ScrollView contentContainerStyle={[s.content, { paddingBottom: inset.bottom + 32 }]}>
      {children}
    </ScrollView>
  </View>;
}

export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return <View style={s.group}>{title ? <Text accessibilityRole="header" style={s.groupLabel}>{title}</Text> : null}<Card style={s.card}>{children}</Card></View>;
}

export function SettingsItem({ label, icon, value, onPress, divider, busy }: {
  label: string; icon: IconName; value?: string; onPress?: () => void; divider?: boolean; busy?: boolean;
}) {
  const content = <>
    <View style={s.settingIcon}>
      {busy ? <ActivityIndicator color={colors.text} /> : <Icon name={icon} color={colors.muted} size={20} />}
    </View>
    {onPress ? <>
      <Text style={s.settingLabel}>{label}</Text>
      {value ? <Text numberOfLines={1} style={s.settingValue}>{value}</Text> : null}
      <Icon name="chevron" color={colors.disabled} size={16} />
    </> : <View style={s.accountText}>
      <Text style={s.accountLabel}>{label}</Text>
      <Text selectable style={s.accountValue}>{value}</Text>
    </View>}
    {divider ? <View style={s.divider} /> : null}
  </>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}，${value}` : label}
    accessibilityState={{ disabled: !!busy, busy: !!busy }} disabled={busy} onPress={onPress}
    style={({ pressed }) => [s.settingRow, pressed && s.settingRowPressed]}>{content}</Pressable>
    : <View style={s.settingRow}>{content}</View>;
}

export function SettingsScreen({ rows, keyStatus, onBack, onOpen, onClearCache, sync, managed = false, accountEmail, onOpenAccount }: {
  rows: MeRow[];
  keyStatus: KeyStatusKind | 'loading' | 'error';
  onBack: () => void;
  onOpen: (row: MeRow) => void;
  onClearCache?: () => Promise<void>;
  sync?: CloudSyncController;
  managed?: boolean;
  accountEmail?: string | null;
  onOpenAccount?: () => void;
}) {
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  useEffect(() => {
    if (!sync) return;
    let active = true;
    const read = () => { void sync.getStatus().then(status => { if (active) setSyncStatus(status); }).catch(() => undefined); };
    read();
    const timer = setInterval(read, 3_000);
    return () => { active = false; clearInterval(timer); };
  }, [sync]);
  const [clearing, setClearing] = useState(false);
  const [clearResult, setClearResult] = useState<'success' | 'error' | null>(null);
  useEffect(() => {
    if (clearResult !== 'success') return;
    const timer = setTimeout(() => setClearResult(null), 1_800);
    return () => clearTimeout(timer);
  }, [clearResult]);
  const clearLock = useRef(false);
  const clear = async () => {
    if (!onClearCache || clearLock.current) return;
    clearLock.current = true;
    setClearing(true); setClearResult(null);
    try {
      await onClearCache();
      setClearResult('success');
      AccessibilityInfo.announceForAccessibility('缓存已清除');
    }
    catch { setClearResult('error'); }
    finally { clearLock.current = false; setClearing(false); }
  };
  const enableSync = async () => {
    if (!sync || syncBusy || !syncStatus) return;
    setSyncBusy(true);
    try {
      if (syncStatus.phase === 'consent_required' || syncStatus.phase === 'disabled') await sync.grantConsent();
      await sync.runNow();
      setSyncStatus(await sync.getStatus());
    } catch { setSyncStatus(null); }
    finally { setSyncBusy(false); }
  };
  const syncText: Record<CloudSyncStatus['phase'], string> = { consent_required: '待隐私授权', disabled: '已停用', syncing: '同步中',
    idle: syncStatus?.pending ? `${syncStatus.pending} 项待同步` : '已同步', offline: '离线', backoff: '稍后自动重试',
    reset_pending: '云端删除待同步', error: '有记录未同步' };
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', privacy: '隐私政策', terms: '用户协议', permissions: '权限说明', about: '关于轻食记', internal: '内部诊断' };
  const icon: Record<MeRow, IconName> = { aiKey: 'key', health: 'person', privacy: 'document', terms: 'document', permissions: 'shield', about: 'details', internal: 'settings' };
  const item = (row: MeRow, divider = false, value?: string) => <SettingsItem key={row} label={label[row]} icon={icon[row]} divider={divider} value={value} onPress={() => onOpen(row)} />;
  return <SettingsLayout onBack={onBack}>
      {managed ? <SettingsGroup title="账号">
        <SettingsItem label="账号邮箱" icon="mail" value={accountEmail ?? '—'} divider />
        <SettingsItem label="账号与安全" icon="shield" onPress={onOpenAccount} divider={!!sync} />
        {sync ? <SettingsItem label="云同步" icon="shield" busy={syncBusy}
          value={syncStatus ? syncText[syncStatus.phase] : '读取中'} onPress={() => { void enableSync(); }} /> : null}
      </SettingsGroup> : null}
      {!managed && rows.includes('aiKey') ? <SettingsGroup title="AI 与识别">{item('aiKey', false, KEY_STATUS_TEXT[keyStatus])}</SettingsGroup> : null}
      <SettingsGroup title="隐私与权限">
        {item('privacy', true)}{item('terms', true)}{item('permissions')}
      </SettingsGroup>
      {rows.includes('internal') ? <SettingsGroup title="开发">{item('internal', false, '内部测试版')}</SettingsGroup> : null}
      {onClearCache ? <View style={s.group}>
        <SettingsGroup title="存储管理">
          <SettingsItem label="清除缓存" icon={clearResult === 'success' ? 'check' : 'sparkles'} busy={clearing} onPress={() => { void clear(); }} />
        </SettingsGroup>
        {clearResult === 'error' ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.feedbackError}>
          缓存清理未完成，请重试
        </Text> : null}
      </View> : null}
      {rows.includes('about') ? <SettingsGroup title="关于">{item('about', false, APP_VERSION)}</SettingsGroup> : null}
    </SettingsLayout>;
}

const s = StyleSheet.create({
  header: { paddingVertical: 8, minHeight: 72, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 24, lineHeight: 32, fontWeight: '700' },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 20, width: '100%', maxWidth: 600, alignSelf: 'center' },
  group: { gap: 8 },
  groupLabel: { color: colors.muted, fontSize: 13, lineHeight: 20, marginLeft: 4, fontWeight: '600', letterSpacing: 0.3 },
  card: { paddingVertical: 4, paddingHorizontal: 16 },
  settingIcon: { width: 28, height: 36, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  settingRowPressed: { backgroundColor: colors.surfaceRaised },
  divider: { position: 'absolute', bottom: 0, left: 40, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  settingLabel: { flex: 1, color: colors.text, fontSize: 16, lineHeight: 24 },
  settingValue: { color: colors.muted, fontSize: 14, lineHeight: 20, maxWidth: '58%', textAlign: 'right', flexShrink: 1 },
  accountText: { flex: 1, gap: 2 },
  accountLabel: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  accountValue: { color: colors.text, fontSize: 16, lineHeight: 24 },
  feedbackError: { color: colors.error, fontSize: 13, lineHeight: 20, marginLeft: 4 },
});
