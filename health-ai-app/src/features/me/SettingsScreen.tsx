import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isMaintenanceActive } from '../../application/maintenanceLock.ts';
import type { MeRow } from '../../app/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import { BackgroundWash } from '../../ui/oura/Texture.tsx';
import { Card, colors, rootTitleStyle } from '../../ui/oura/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { ConfirmDialog, PillButton } from '../../ui/moonlight/Page.tsx';

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = { none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停', awaiting_resume: '等待确认', loading: '读取中', error: '读取失败' };

/** 我的子页：沿用原设置项、功能门控与清除数据确认流程。 */
export function SettingsScreen({ rows, keyStatus, onBack, onOpen, onClearData }: {
  rows: MeRow[];
  keyStatus: KeyStatusKind | 'loading' | 'error';
  onBack: () => void;
  onOpen: (row: MeRow) => void;
  onClearData?: () => Promise<void>;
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
  const inset = useSafeAreaInsets();
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', reminders: '提醒与时间规则', data: '数据与隐私', privacy: '隐私说明', help: '使用帮助', internal: '内部诊断' };
  const settingsRows = rows.filter((row) => row !== 'health');
  const icon = { aiKey: 'key', health: 'person', reminders: 'calendar', data: 'shield', privacy: 'document', help: 'details', internal: 'settings' } as const;
  return <View style={{flex: 1, backgroundColor: colors.background, paddingTop: inset.top}}>
    <BackgroundWash />
    <View accessibilityElementsHidden={confirmClear} importantForAccessibility={confirmClear ? 'no-hide-descendants' : 'auto'} style={s.header}>
      <SurfaceIconButton icon="back" label="返回我的" onPress={onBack} />
      <Text accessibilityRole="header" style={rootTitleStyle}>设置</Text>
    </View>
    <ScrollView accessibilityElementsHidden={confirmClear} importantForAccessibility={confirmClear ? 'no-hide-descendants' : 'auto'} contentContainerStyle={[s.content, {paddingBottom: inset.bottom + 32}]}>
        <Card style={{paddingHorizontal: 20}}>
          {settingsRows.map((r, i) => <Pressable key={r} accessibilityRole="button" accessibilityLabel={[label[r], r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : r === 'internal' ? '内部测试版' : null].filter(Boolean).join('，')} onPress={() => onOpen(r)}
            style={({pressed}) => [s.settingRow, {opacity: pressed ? 0.55 : 1}]}>
            <View style={s.settingIcon}><Icon name={icon[r]} color={r === 'aiKey' ? colors.blue : r === 'data' || r === 'privacy' ? colors.sage : colors.lavender} size={20} /></View>
            <Text style={s.settingLabel}>{label[r]}</Text>
            {r === 'aiKey' || r === 'internal' ? <Text style={s.settingValue}>{r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : '内部测试版'}</Text> : null}
            <Icon name="chevron" color={colors.subtle} size={18} />
            {i < settingsRows.length - 1 ? <View style={s.divider}/> : null}
          </Pressable>)}
        </Card>
        <PillButton label="清除数据" variant="danger" busy={clearing} onPress={() => { setClearError(null); setConfirmClear(true); }} />
    </ScrollView>
    <ConfirmDialog visible={confirmClear} title="清除所有数据？" destructive busy={clearing}
      cancelLabel="取消" confirmLabel="清除数据" onCancel={() => { if (!clearing && !isMaintenanceActive()) setConfirmClear(false); }} onConfirm={() => { void clear(); }}
      paragraphs={['将清除所有餐食记录与照片、目标、健康档案和设置，只保留 DeepSeek Key（及其暂停设置）。此操作不可撤销。', clearError]} />
  </View>;
}

const s = StyleSheet.create({
  header: { paddingTop: 24, paddingBottom: 8, minHeight: 72, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 14 },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 12, width: '100%', maxWidth: 600, alignSelf: 'center' },
  settingIcon: { width: 20, height: 24, justifyContent: 'center', alignItems: 'center' },
  settingRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { position:'absolute', bottom:0, left:32, right:0, height:1, backgroundColor:'#EEF1F5' },
  settingLabel: { color: colors.text, fontSize: 14, lineHeight: 22, flex: 1, fontWeight: '500' },
  settingValue: { color: colors.muted, fontSize: 13, lineHeight: 19 },
});
