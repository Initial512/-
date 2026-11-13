import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { mealPeriod } from '../../domain/meals/period.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { colors as qingshi } from '../../ui/qingshi/index.tsx';

export type MealType = ReturnType<typeof mealPeriod>;

export function MealTypeChips({ value, onChange, disabled = false }: {
  value: MealType; onChange: (value: MealType) => void; disabled?: boolean;
}) {
  const { colors } = useMoonlight();
  return <View style={s.chips}>
    {(['早餐', '午餐', '晚餐', '加餐'] as const).map(period => <Pressable key={period} accessibilityRole="button" accessibilityLabel={period}
      accessibilityState={{ selected: period === value, disabled }} disabled={disabled} onPress={() => onChange(period)}
      style={[s.chip, period === value ? { backgroundColor: colors.ink, borderColor: colors.ink } : { backgroundColor: colors.surface, borderColor: qingshi.control }]}>
      <Text style={{ color: period === value ? '#FFFFFF' : colors.ink, fontSize: 15, fontWeight: '600' }}>{period}</Text>
    </Pressable>)}
  </View>;
}
const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, minWidth: 64, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
});
