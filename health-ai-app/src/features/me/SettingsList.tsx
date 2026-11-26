import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../ui/moonlight/Icon.tsx';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { Card, colors } from '../../ui/qingshi/index.tsx';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';

export function SettingsLayout({ title, onBack, backLabel = '返回设置', children, overlay }: {
  title: string; onBack: () => void; backLabel?: string; children: ReactNode; overlay?: ReactNode;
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
    {overlay}
  </View>;
}

export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return <View style={s.group}>
    {title ? <Text accessibilityRole="header" aria-level={2} style={s.groupLabel}>{title}</Text> : null}
    <Card style={s.card}>{children}</Card>
  </View>;
}

export function SettingsItem({ label, icon, value, onPress, divider, busy, danger, summary, detail, emphasis, chevron = true }: {
  label: string; icon: IconName; value?: string; onPress?: () => void; divider?: boolean; busy?: boolean;
  danger?: boolean; summary?: boolean; detail?: string; emphasis?: boolean; chevron?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const color = danger ? colors.error : emphasis ? colors.action : colors.muted;
  const content = <>
    <View style={s.icon}>
      {busy ? <ActivityIndicator size="small" color={color} /> : <Icon name={icon} color={color} size={19} weight="regular" />}
    </View>
    <View style={s.labelColumn}>
      <Text style={[s.label, summary && s.summaryLabel, emphasis && s.emphasis, (danger || emphasis) && { color }]}>{label}</Text>
      {summary && value ? <Text selectable style={s.summaryValue}>{value}</Text> : null}
      {detail ? <Text style={s.note}>{detail}</Text> : null}
    </View>
    {!summary && value ? <Text style={s.value}>{value}</Text> : null}
    {onPress && chevron ? <View style={s.chevron}><Icon name="chevron" color={colors.muted} size={14} /></View> : null}
    {divider ? <View style={s.divider} /> : null}
  </>;
  if (!onPress) return <View style={s.row}>{content}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}，${value}` : label} accessibilityHint={detail}
    onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    disabled={busy} accessibilityState={{ disabled: !!busy, busy: !!busy }}
    style={({ pressed }) => [s.row, (pressed || hovered) && s.pressed, focused && s.focused]}>{content}</Pressable>;
}

export function SettingsNote({ children, error }: { children: ReactNode; error?: boolean }) {
  return <Text accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion={error ? 'polite' : 'none'}
    style={[s.note, s.outsideNote, error && { color: colors.error }]}>{children}</Text>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 64, paddingHorizontal: 16, paddingVertical: 8, width: '100%', maxWidth: 600,
    alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, color: colors.text, fontSize: 24, lineHeight: 32, fontWeight: '700' },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 16, width: '100%', maxWidth: 600, alignSelf: 'center' },
  group: { gap: 6 },
  groupLabel: { color: colors.muted, fontSize: 13, lineHeight: 20, marginLeft: 4, fontWeight: '600' },
  card: { padding: 0, borderRadius: 16, boxShadow: 'none', overflow: 'hidden' },
  row: { minHeight: 56, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pressed: { backgroundColor: colors.surfaceRaised },
  focused: { boxShadow: `inset 0 0 0 2px ${colors.action}` },
  icon: { width: 22, flexShrink: 0, alignItems: 'center' },
  labelColumn: { flex: 1, minWidth: 0, gap: 2 },
  label: { color: colors.text, fontSize: 16, lineHeight: 23 },
  emphasis: { fontWeight: '600' },
  value: { color: colors.muted, fontSize: 14, lineHeight: 20, maxWidth: '49%', flexShrink: 1, textAlign: 'right' },
  summaryLabel: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  summaryValue: { color: colors.text, fontSize: 16, lineHeight: 22 },
  note: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  outsideNote: { marginHorizontal: 4 },
  chevron: { width: 14, flexShrink: 0, alignItems: 'center' },
  divider: { position: 'absolute', bottom: 0, left: 46, right: 14, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});
