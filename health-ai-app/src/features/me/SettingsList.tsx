import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../ui/moonlight/Icon.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { Card, colors, quietCardShadow, radius } from '../../ui/qingshi/index.tsx';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';

export function SettingsLayout({ title, onBack, backLabel = '返回设置', children }: {
  title: string; onBack: () => void; backLabel?: string; children: ReactNode;
}) {
  const inset = useSafeAreaInsets();
  return <View style={[s.page, { paddingTop: inset.top }]}>
    <BackgroundWash />
    <View style={s.header}>
      <SurfaceIconButton icon="back" label={backLabel} onPress={onBack} />
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
    </View>
    <ScrollView contentContainerStyle={[s.content, { paddingBottom: inset.bottom + 24 }]}>
      {children}
    </ScrollView>
  </View>;
}

export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return <View style={s.group}>
    {title ? <Text accessibilityRole="header" aria-level={2} style={s.groupLabel}>{title}</Text> : null}
    <Card style={s.card}>{children}</Card>
  </View>;
}

export function SettingsItem({ label, icon, value, onPress, divider, busy, disabled, danger, summary, detail, emphasis, accessory, chevron = true }: {
  label: string; icon: IconName; value?: string; onPress?: () => void; divider?: boolean; busy?: boolean;
  disabled?: boolean; danger?: boolean; summary?: boolean; detail?: string; emphasis?: boolean; accessory?: ReactNode; chevron?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const color = danger ? colors.error : emphasis ? colors.action : colors.mistBlue;
  // emphasis（退出登录）：独立一张卡，文字居中、不带图标和箭头。
  const content = emphasis ? <>
    {busy ? <ActivityIndicator size="small" color={color} /> : null}
    <Text style={[s.label, s.emphasis, { color }]}>{label}</Text>
  </> : <>
    <View style={[s.icon, danger && s.dangerIcon]}>
      {busy ? <ActivityIndicator size="small" color={color} /> : <Icon name={icon} color={color} size={18} weight="regular" />}
    </View>
    <View style={s.labelColumn}>
      <Text style={[s.label, summary && s.summaryLabel, danger && { color }]}>{label}</Text>
      {summary && value ? <Text selectable style={s.summaryValue}>{value}</Text> : null}
      {detail ? <Text style={s.note}>{detail}</Text> : null}
    </View>
    {!summary && value ? <Text style={s.value}>{value}</Text> : null}
    {accessory}
    {onPress && chevron ? <View style={s.chevron}><Icon name="chevron" color={colors.disabled} size={14} /></View> : null}
    {divider ? <View style={s.divider} /> : null}
  </>;
  if (!onPress) return <View style={s.row}>{content}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}，${value}` : label} accessibilityHint={detail}
    onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    disabled={busy || disabled} accessibilityState={{ disabled: !!(busy || disabled), busy: !!busy }}
    style={({ pressed }) => [s.row, emphasis && s.centered, disabled && s.disabled, !disabled && (pressed || hovered) && s.pressed, focused && s.focused]}>{content}</Pressable>;
}

export function SettingsNote({ children, error, live }: { children: ReactNode; error?: boolean; live?: boolean }) {
  return <Text accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion={error || live ? 'polite' : 'none'}
    style={[s.note, s.outsideNote, error && { color: colors.error }]}>{children}</Text>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 64, paddingHorizontal: 20, paddingVertical: 8, width: '100%', maxWidth: 600,
    alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 24, lineHeight: 32, fontWeight: '700', letterSpacing: -0.3 },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 20, width: '100%', maxWidth: 600, alignSelf: 'center' },
  group: { gap: 8 },
  // 分组名：小一号、加字距，和卡内文字左缘对齐。
  groupLabel: { color: colors.muted, fontSize: 12, lineHeight: 16, marginLeft: 16, fontWeight: '600', letterSpacing: 0.6 },
  card: { padding: 0, borderRadius: radius.card, boxShadow: quietCardShadow, overflow: 'hidden' },
  row: { minHeight: 58, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  centered: { justifyContent: 'center', gap: 8 },
  pressed: { backgroundColor: colors.surfaceRaised },
  disabled: { opacity: 0.55 },
  focused: { boxShadow: `inset 0 0 0 2px ${colors.action}` },
  // 图标放进淡蓝圆角小方块，整列对齐，比裸线条图标更稳。
  icon: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.surfaceRaised, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  dangerIcon: { backgroundColor: colors.dangerTint },
  labelColumn: { flex: 1, minWidth: 0, gap: 2 },
  label: { color: colors.text, fontSize: 16, lineHeight: 23 },
  emphasis: { fontWeight: '600' },
  value: { color: colors.muted, fontSize: 14, lineHeight: 20, maxWidth: '49%', flexShrink: 1, textAlign: 'right' },
  summaryLabel: { color: colors.muted, fontSize: 12, lineHeight: 16 },
  summaryValue: { color: colors.text, fontSize: 16, lineHeight: 22 },
  note: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  outsideNote: { marginHorizontal: 4 },
  chevron: { width: 14, flexShrink: 0, alignItems: 'center' },
  divider: { position: 'absolute', bottom: 0, left: 60, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});
