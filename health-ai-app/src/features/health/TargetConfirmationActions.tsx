import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions, type TextLayoutEvent } from 'react-native';
import { colors } from '../../ui/qingshi/index.tsx';
import { ACTION_INSET, ACTION_MIN_HEIGHT, OnboardingPressable, ui } from './OnboardingUI.tsx';

/** Shared measured height lets either label wrap without making the actions unequal. */
export function TargetConfirmationActions({ onBack, onConfirm, busy, confirmDisabled = false }: {
  onBack: () => void; onConfirm: () => void; busy: boolean; confirmDisabled?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const [textHeights, setTextHeights] = useState([0, 0]);
  const minHeight = Math.max(ACTION_MIN_HEIGHT, Math.ceil(Math.max(24 * fontScale, ...textHeights)) + ACTION_INSET * 2);
  const measure = (index: number) => (event: TextLayoutEvent) => {
    const measured = event.nativeEvent.lines.reduce((sum, line) => sum + line.height, 0);
    setTextHeights(current => current[index] === measured ? current : current.map((value, i) => i === index ? measured : value));
  };
  return <View testID="target-confirmation-actions" style={s.actions}>
    <OnboardingPressable accessibilityRole="button" accessibilityLabel="返回修改资料" disabled={busy} onPress={onBack}
      style={[ui.button, s.button, { minHeight, backgroundColor: '#FFFFFF', borderColor: colors.border }]}>
      <Text onTextLayout={measure(0)} style={[s.label, { color: colors.text }]}>返回修改资料</Text>
    </OnboardingPressable>
    <OnboardingPressable accessibilityRole="button" accessibilityLabel={busy ? '正在确认…' : '确认并启用这份目标'} disabled={confirmDisabled || busy} busy={busy} onPress={onConfirm}
      style={[ui.button, s.button, { minHeight, backgroundColor: colors.text, borderColor: 'transparent' }]}>
      <View style={s.primaryLabel}>
        {busy ? <ActivityIndicator size={16} color="#FFFFFF" /> : null}
        <Text onTextLayout={measure(1)} style={[s.label, { color: '#FFFFFF' }]}>{busy ? '保存中…' : '确认并启用这份目标'}</Text>
      </View>
    </OnboardingPressable>
  </View>;
}

const s = StyleSheet.create({
  actions: { gap: 14, width: '100%' },
  button: { width: '100%' },
  label: { fontSize: 16, lineHeight: 24, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  primaryLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, maxWidth: '100%' },
});
