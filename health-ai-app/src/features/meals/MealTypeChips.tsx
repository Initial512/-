import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { mealPeriod } from '../records/recordsModel.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

export type MealType = ReturnType<typeof mealPeriod>;

export function MealTypeChips({ value, onChange, disabled = false }: {
  value: MealType; onChange: (value: MealType) => void; disabled?: boolean;
}) {
  const { colors } = useMoonlight();
  return <View style={s.chips}>
    {(['早餐', '午餐', '晚餐', '加餐'] as const).map(period => <Pressable key={period} accessibilityRole="button" accessibilityLabel={period}
      accessibilityState={{ selected: period === value, disabled }} disabled={disabled} onPress={() => onChange(period)}
      style={[s.chip, { backgroundColor: period === value ? colors.ink : colors.tint }]}>
      <Text style={{ color: period === value ? '#FFFFFF' : colors.ink, fontSize: 16, fontWeight: '600' }}>{period}</Text>
    </Pressable>)}
  </View>;
}
const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, minWidth: 48, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center' },
});
