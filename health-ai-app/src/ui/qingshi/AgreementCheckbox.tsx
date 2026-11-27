import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../moonlight/Icon.tsx';
import { colors } from './index.tsx';

export function AgreementCheckbox({ checked, onChange, label, disabled = false, onTerms, onPrivacy }: {
  checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean;
  onTerms?: () => void; onPrivacy?: () => void;
}) {
  return <View style={styles.row}>
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }} aria-checked={checked} disabled={disabled}
      onPress={() => onChange(!checked)} hitSlop={6} style={({ pressed }) => [styles.checkboxHit, { opacity: disabled ? 0.5 : pressed ? 0.65 : 1 }]}>
      <View style={[styles.box, checked && styles.boxChecked]}>{checked ? <Icon name="check" color="#FFFFFF" size={14} /> : null}</View>
    </Pressable>
    {onTerms || onPrivacy ? <Text style={styles.label}>我已阅读并同意
      <Text accessibilityRole="button" accessibilityLabel="用户协议" accessibilityState={{ disabled }} onPress={disabled ? undefined : onTerms} style={styles.link}>《用户协议》</Text>
      和
      <Text accessibilityRole="button" accessibilityLabel="隐私政策" accessibilityState={{ disabled }} onPress={disabled ? undefined : onPrivacy} style={styles.link}>《隐私政策》</Text>
    </Text> : <Text accessible={false} style={styles.label} onPress={disabled ? undefined : () => onChange(!checked)}>{label}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  checkboxHit: { width: 40, minHeight: 44, alignItems: 'flex-start', justifyContent: 'center' },
  box: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#C3CEDA', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  boxChecked: { backgroundColor: colors.text, borderColor: colors.text },
  label: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 21 },
  link: { color: colors.text, fontWeight: '600' },
});
