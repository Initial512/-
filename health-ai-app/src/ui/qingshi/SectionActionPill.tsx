import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../moonlight/Icon.tsx';
import { colors } from './index.tsx';

export function SectionActionPill({ label, accessibilityLabel, onPress, hitSlop }: {
  label: string; accessibilityLabel: string; onPress: () => void; hitSlop?: number;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} hitSlop={hitSlop}
    style={({ pressed }) => [s.action, pressed && s.pressed]}>
    <View style={s.pill}>
      <Text style={s.label}>{label}</Text><Icon name="chevron" color={colors.muted} size={12} />
    </View>
  </Pressable>;
}

const s = StyleSheet.create({
  action: { minHeight: 44, minWidth: 48, flexShrink: 1, alignItems: 'flex-end', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 28, paddingLeft: 12, paddingRight: 8, borderRadius: 14, backgroundColor: colors.surfaceRaised },
  label: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '600', flexShrink: 1 },
});
