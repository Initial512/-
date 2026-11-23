import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MeRow } from '../../config/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { Card, colors } from '../../ui/qingshi/index.tsx';
import { Icon, type IconName } from '../../ui/moonlight/Icon.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';
import { APP_VERSION } from '../../config/appMetadata.ts';

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = { none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停', awaiting_resume: '等待确认', loading: '读取中', error: '读取失败' };

export function SettingsLayout({ onBack, children, dialogOpen = false }: { onBack: () => void; children: ReactNode; dialogOpen?: boolean }) {
  const inset = useSafeAreaInsets();
  return <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: inset.top }}>
    <BackgroundWash />
    <View accessibilityElementsHidden={dialogOpen} importantForAccessibility={dialogOpen ? 'no-hide-descendants' : 'auto'} style={s.header}>
      <SurfaceIconButton icon="back" label="返回我的" onPress={onBack} />
      <Text accessibilityRole="header" style={s.title}>设置</Text>
    </View>
    <ScrollView accessibilityElementsHidden={dialogOpen} importantForAccessibility={dialogOpen ? 'no-hide-descendants' : 'auto'}
      contentContainerStyle={[s.content, { paddingBottom: inset.bottom + 32 }]}>
      {children}
    </ScrollView>
  </View>;
}

export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return <View style={s.group}>{title ? <Text accessibilityRole="header" style={s.groupLabel}>{title}</Text> : null}<Card style={s.card}>{children}</Card></View>;
}

export function SettingsItem({ label, detail, icon, value, onPress, divider, danger, busy }: {
  label: string; detail?: string; icon: IconName; value?: string; onPress?: () => void; divider?: boolean; danger?: boolean; busy?: boolean;
}) {
  const color = danger ? colors.error : colors.text;
  const content = <>
    <View style={s.settingIcon}>
      {busy ? <ActivityIndicator color={color} /> : <Icon name={icon} color={danger ? colors.error : colors.muted} size={20} />}
    </View>
    {onPress ? <>
      <View style={s.itemText}><Text style={[s.settingLabel, { color }]}>{label}</Text>{detail ? <Text style={s.settingDetail}>{detail}</Text> : null}</View>
      {value ? <Text numberOfLines={2} style={s.settingValue}>{value}</Text> : null}
      {!danger ? <Icon name="chevron" color={colors.disabled} size={16} /> : null}
    </> : <View style={s.itemText}>
      <Text style={s.itemLabel}>{label}</Text>
      <Text selectable style={s.emailValue}>{value}</Text>
    </View>}
    {divider ? <View style={s.divider} /> : null}
  </>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}，${value}` : label}
    accessibilityState={{ disabled: !!busy, busy: !!busy }} disabled={busy} onPress={onPress}
    style={({ pressed }) => [s.settingRow, pressed && s.settingRowPressed]}>{content}</Pressable>
    : <View style={s.settingRow}>{content}</View>;
}

export function SettingsScreen({ rows, keyStatus, onBack, onOpen, onClearData, isMaintenanceActive, managed = false, accountEmail, onOpenAccount }: {
  rows: MeRow[];
  keyStatus: KeyStatusKind | 'loading' | 'error';
  onBack: () => void;
  onOpen: (row: MeRow) => void;
  onClearData?: () => Promise<void>;
  isMaintenanceActive: () => boolean;
  managed?: boolean;
  accountEmail?: string | null;
  onOpenAccount?: () => void;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const clearLock = useRef(false);
  const clear = async () => {
    if (!onClearData || clearLock.current) return;
    clearLock.current = true;
    setClearing(true); setClearError(null);
    try { await onClearData(); setConfirmClear(false); }
    catch (error) { setClearError(error instanceof Error ? error.message : '清除失败，请重试'); }
    finally { clearLock.current = false; setClearing(false); }
  };
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', privacy: '隐私政策', terms: '用户协议', permissions: '权限说明', about: '关于轻食记', internal: '内部诊断' };
  const icon: Record<MeRow, IconName> = { aiKey: 'key', health: 'person', privacy: 'document', terms: 'document', permissions: 'shield', about: 'details', internal: 'settings' };
  const item = (row: MeRow, divider = false, value?: string) => <SettingsItem key={row} label={label[row]} icon={icon[row]} divider={divider} value={value} onPress={() => onOpen(row)} />;
  return <>
    <SettingsLayout onBack={onBack} dialogOpen={confirmClear}>
      {managed ? <SettingsGroup title="账号">
        <SettingsItem label="账号邮箱" icon="mail" value={accountEmail ?? '—'} divider />
        <SettingsItem label="账号与安全" detail="修改密码、退出登录与账号注销" icon="shield" onPress={onOpenAccount} />
      </SettingsGroup> : null}
      {!managed && rows.includes('aiKey') ? <SettingsGroup title="AI 与识别">{item('aiKey', false, KEY_STATUS_TEXT[keyStatus])}</SettingsGroup> : null}
      <SettingsGroup title="隐私与权限">
        {item('privacy', true)}{item('terms', true)}{item('permissions')}
      </SettingsGroup>
      {rows.includes('about') ? <SettingsGroup title="关于">{item('about', false, APP_VERSION)}</SettingsGroup> : null}
      {rows.includes('internal') ? <SettingsGroup title="开发">{item('internal', false, '内部测试版')}</SettingsGroup> : null}
      {onClearData ? <SettingsGroup title="本机数据">
        <SettingsItem label="清除数据" detail={managed ? '仅清除此账号在本机的餐食、照片、档案、目标与设置' : '删除本机餐食、照片、档案、目标与设置'} icon="trash" danger busy={clearing} onPress={() => { setClearError(null); setConfirmClear(true); }} />
      </SettingsGroup> : null}
    </SettingsLayout>
    <ConfirmDialog visible={confirmClear} title={managed ? '清除此账号的本机数据？' : '清除所有数据？'} destructive busy={clearing}
      cancelLabel="取消" confirmLabel="清除数据" onCancel={() => { if (!clearing && !isMaintenanceActive()) setConfirmClear(false); }} onConfirm={() => { void clear(); }}
      paragraphs={[managed ? `将永久清除 ${accountEmail ?? '当前账号'} 在本机的餐食记录、照片、目标、健康档案和设置。服务器账号仍可使用。` : '将清除所有餐食记录与照片、目标、健康档案和设置，只保留 DeepSeek Key（及其暂停设置）。此操作不可撤销。', clearError]} />
  </>;
}

const s = StyleSheet.create({
  header: { paddingVertical: 8, minHeight: 72, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 24, lineHeight: 32, fontWeight: '700' },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 20, width: '100%', maxWidth: 600, alignSelf: 'center' },
  group: { gap: 8 },
  groupLabel: { color: colors.muted, fontSize: 13, lineHeight: 20, marginLeft: 4, fontWeight: '600', letterSpacing: 0.3 },
  card: { paddingVertical: 4, paddingHorizontal: 16 },
  settingIcon: { width: 28, height: 36, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  settingRowPressed: { backgroundColor: colors.surfaceRaised },
  divider: { position: 'absolute', bottom: 0, left: 40, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  settingLabel: { color: colors.text, fontSize: 16, lineHeight: 24 },
  settingDetail: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  settingValue: { color: colors.muted, fontSize: 14, lineHeight: 20, maxWidth: '42%', textAlign: 'right', flexShrink: 1 },
  itemText: { flex: 1, gap: 2 },
  itemLabel: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  emailValue: { color: colors.text, fontSize: 16, lineHeight: 24 },
});
