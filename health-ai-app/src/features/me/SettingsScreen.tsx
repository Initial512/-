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

export function SettingsGroup({ children }: { children: ReactNode }) {
  return <Card style={s.card}>{children}</Card>;
}

export function SettingsItem({ label, icon, value, onPress, divider, danger, busy }: {
  label: string; icon: IconName; value?: string; onPress?: () => void; divider?: boolean; danger?: boolean; busy?: boolean;
}) {
  const color = danger ? colors.error : colors.text;
  const content = <>
    <View style={[s.settingIcon, danger && { backgroundColor: colors.dangerTint }]}>
      {busy ? <ActivityIndicator color={color} /> : <Icon name={icon} color={color} size={20} />}
    </View>
    {onPress ? <>
      <Text style={[s.settingLabel, { color }]}>{label}</Text>
      {value ? <Text style={s.settingValue}>{value}</Text> : null}
      {!danger ? <Icon name="chevron" color={colors.disabled} size={16} /> : null}
    </> : <View style={s.itemText}>
      <Text style={s.settingValue}>{label}</Text>
      <Text selectable style={s.emailValue}>{value}</Text>
    </View>}
    {divider ? <View style={s.divider} /> : null}
  </>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}，${value}` : label}
    accessibilityState={{ disabled: !!busy, busy: !!busy }} disabled={busy} onPress={onPress}
    style={({ pressed }) => [s.settingRow, { opacity: pressed ? 0.55 : 1 }]}>{content}</Pressable>
    : <View style={s.settingRow}>{content}</View>;
}

/** 我的子页：沿用原设置项、功能门控与清除数据确认流程。 */
export function SettingsScreen({ rows, keyStatus, onBack, onOpen, onClearData, isMaintenanceActive }: {
  rows: MeRow[];
  keyStatus: KeyStatusKind | 'loading' | 'error';
  onBack: () => void;
  onOpen: (row: MeRow) => void;
  onClearData?: () => Promise<void>;
  isMaintenanceActive: () => boolean;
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
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', privacy: '隐私说明', internal: '内部诊断' };
  const settingsRows = rows.filter((row) => row !== 'health');
  const icon = { aiKey: 'key', health: 'person', privacy: 'document', internal: 'settings' } as const;
  return <>
    <SettingsLayout onBack={onBack} dialogOpen={confirmClear}>
      <SettingsGroup>
        {settingsRows.map((row, index) => <SettingsItem key={row} label={label[row]} icon={icon[row]} divider={index < settingsRows.length - 1}
          value={row === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : row === 'internal' ? '内部测试版' : undefined} onPress={() => onOpen(row)} />)}
      </SettingsGroup>
      <SettingsGroup>
        <SettingsItem label="清除数据" icon="trash" danger busy={clearing} onPress={() => { setClearError(null); setConfirmClear(true); }} />
      </SettingsGroup>
    </SettingsLayout>
    <ConfirmDialog visible={confirmClear} title="清除所有数据？" destructive busy={clearing}
      cancelLabel="取消" confirmLabel="清除数据" onCancel={() => { if (!clearing && !isMaintenanceActive()) setConfirmClear(false); }} onConfirm={() => { void clear(); }}
      paragraphs={['将清除所有餐食记录与照片、目标、健康档案和设置，只保留 DeepSeek Key（及其暂停设置）。此操作不可撤销。', clearError]} />
  </>;
}

const s = StyleSheet.create({
  // 二级页标题与「AI 与 Key」等整页一致：24/700，贴着返回钮。
  header: { paddingVertical: 8, minHeight: 72, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 24, lineHeight: 32, fontWeight: '700' },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 12, width: '100%', maxWidth: 600, alignSelf: 'center' },
  card: { paddingVertical: 4, paddingHorizontal: 16 },
  settingIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceRaised, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  divider: { position: 'absolute', bottom: 0, left: 48, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  settingLabel: { color: colors.text, fontSize: 16, lineHeight: 24, flex: 1 },
  settingValue: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  itemText: { flex: 1, gap: 2 },
  emailValue: { color: colors.text, fontSize: 16, lineHeight: 24 },
});
