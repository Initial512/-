import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../../ui/qingshi/index.tsx';

export function AuthSwitchLink({ text, action, onPress, disabled = false }: {
  text: string; action: string; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${text}${action}`} accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [s.link, (pressed || disabled) && s.dimmed]}>
    <Text style={s.text}>{text}<Text style={s.action}>{action}</Text></Text>
  </Pressable>;
}

const s = StyleSheet.create({
  link: { minHeight: 44, paddingVertical: 8, justifyContent: 'center', alignItems: 'center' },
  dimmed: { opacity: 0.65 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  action: { color: colors.text, fontWeight: '600', textDecorationLine: 'underline', textDecorationColor: 'rgba(23,36,59,0.3)' },
});
