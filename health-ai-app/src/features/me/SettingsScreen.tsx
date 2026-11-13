import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MeRow } from '../../config/featureFlags.ts';
import type { KeyStatusKind } from '../../application/keySetup.ts';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { Card, colors } from '../../ui/qingshi/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { ConfirmDialog } from '../../ui/moonlight/Page.tsx';

const KEY_STATUS_TEXT: Record<KeyStatusKind | 'loading' | 'error', string> = { none: '未设置', verified: '已验证', unverified: '未验证', legacy: '未测试', paused: '已暂停', awaiting_resume: '等待确认', loading: '读取中', error: '读取失败' };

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
  const inset = useSafeAreaInsets();
  const label: Record<MeRow, string> = { aiKey: 'AI 与 Key', health: '健康档案与目标', privacy: '隐私说明', internal: '内部诊断' };
  const settingsRows = rows.filter((row) => row !== 'health');
  const icon = { aiKey: 'key', health: 'person', privacy: 'document', internal: 'settings' } as const;
  return <View style={{flex: 1, backgroundColor: colors.background, paddingTop: inset.top}}>
    <BackgroundWash />
    <View accessibilityElementsHidden={confirmClear} importantForAccessibility={confirmClear ? 'no-hide-descendants' : 'auto'} style={s.header}>
      <SurfaceIconButton icon="back" label="返回我的" onPress={onBack} />
      <Text accessibilityRole="header" style={s.title}>设置</Text>
    </View>
    <ScrollView accessibilityElementsHidden={confirmClear} importantForAccessibility={confirmClear ? 'no-hide-descendants' : 'auto'} contentContainerStyle={[s.content, {paddingBottom: inset.bottom + 32}]}>
        <Card style={s.card}>
          {settingsRows.map((r, i) => <Pressable key={r} accessibilityRole="button" accessibilityLabel={[label[r], r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : r === 'internal' ? '内部测试版' : null].filter(Boolean).join('，')} onPress={() => onOpen(r)}
            style={({pressed}) => [s.settingRow, {opacity: pressed ? 0.55 : 1}]}>
            <View style={s.settingIcon}><Icon name={icon[r]} color={colors.text} size={20} /></View>
            <Text style={s.settingLabel}>{label[r]}</Text>
            {r === 'aiKey' || r === 'internal' ? <Text style={s.settingValue}>{r === 'aiKey' ? KEY_STATUS_TEXT[keyStatus] : '内部测试版'}</Text> : null}
            <Icon name="chevron" color={colors.disabled} size={16} />
            {i < settingsRows.length - 1 ? <View style={s.divider}/> : null}
          </Pressable>)}
        </Card>
        {/* 破坏性操作单独一组、放在最后：和上面的入口同一种行，只用错误色区分，不再是页面上最醒目的大按钮。 */}
        <Card style={s.card}>
          <Pressable accessibilityRole="button" accessibilityLabel="清除数据" accessibilityState={{ disabled: clearing, busy: clearing }} disabled={clearing}
            onPress={() => { setClearError(null); setConfirmClear(true); }} style={({pressed}) => [s.settingRow, {opacity: pressed ? 0.55 : 1}]}>
            <View style={[s.settingIcon, {backgroundColor: colors.dangerTint}]}>{clearing ? <ActivityIndicator color={colors.error} /> : <Icon name="trash" color={colors.error} size={20} />}</View>
            <Text style={[s.settingLabel, {color: colors.error}]}>清除数据</Text>
          </Pressable>
        </Card>
    </ScrollView>
    <ConfirmDialog visible={confirmClear} title="清除所有数据？" destructive busy={clearing}
      cancelLabel="取消" confirmLabel="清除数据" onCancel={() => { if (!clearing && !isMaintenanceActive()) setConfirmClear(false); }} onConfirm={() => { void clear(); }}
      paragraphs={['将清除所有餐食记录与照片、目标、健康档案和设置，只保留 DeepSeek Key（及其暂停设置）。此操作不可撤销。', clearError]} />
  </View>;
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
});
