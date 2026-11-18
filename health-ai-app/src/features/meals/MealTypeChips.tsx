import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import type { mealPeriod } from '../../domain/meals/period.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { colors as qingshi } from '../../ui/qingshi/index.tsx';
import { isDeliberateTap, type ScrollTapGuard, type TouchPoint } from './scrollTapGuard.ts';

export type MealType = ReturnType<typeof mealPeriod>;

function point(e: GestureResponderEvent | undefined) {
  const n = e?.nativeEvent;
  return n && Number.isFinite(n.pageX) && Number.isFinite(n.pageY)
    ? { pageX: n.pageX, pageY: n.pageY, locationX: n.locationX ?? 0, locationY: n.locationY ?? 0 } : null;
}

/** 餐次只在页面静止时的原地点按才改变；滚动中、惯性刚停或按下后滑开都不算。 */
export function MealTypeChips({ value, onChange, disabled = false, scrollGuard, now = Date.now }: {
  value: MealType; onChange: (value: MealType) => void; disabled?: boolean;
  scrollGuard?: ScrollTapGuard; now?: () => number;
}) {
  const { colors } = useMoonlight();
  const start = useRef<TouchPoint | null>(null);
  const pressIn = (e: GestureResponderEvent) => {
    const p = point(e);
    start.current = p ? { ...p, at: now(), scrolling: scrollGuard?.read().scrolling ?? false } : null;
  };
  const press = (period: MealType, e: GestureResponderEvent | undefined) => {
    const begin = start.current;
    start.current = null;
    if (!isDeliberateTap(begin, point(e), scrollGuard?.read() ?? null)) return;
    onChange(period);
  };
  return <View style={s.chips}>
    {(['早餐', '午餐', '晚餐', '加餐'] as const).map(period => <Pressable key={period} accessibilityRole="button" accessibilityLabel={period}
      accessibilityState={{ selected: period === value, disabled }} disabled={disabled}
      onPressIn={pressIn} onPress={(e) => press(period, e)}
      style={[s.chip, period === value ? { backgroundColor: colors.ink, borderColor: colors.ink } : { backgroundColor: colors.surface, borderColor: qingshi.control }]}>
      <Text style={{ color: period === value ? '#FFFFFF' : colors.ink, fontSize: 15, fontWeight: '600' }}>{period}</Text>
    </Pressable>)}
  </View>;
}
const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, minWidth: 64, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
});
