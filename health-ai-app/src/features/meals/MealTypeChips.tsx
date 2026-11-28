import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import type { mealPeriod } from '../../domain/meals/period.ts';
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
  const { fontScale } = useWindowDimensions();
  const wrap = fontScale > 1.3;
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
  return <View style={[s.track, wrap && s.trackWrapped]}>
    {(['早餐', '午餐', '晚餐', '加餐'] as const).map(period => {
      const selected = period === value;
      return <Pressable key={period} accessibilityRole="button" accessibilityLabel={period}
        accessibilityState={{ selected, disabled }} disabled={disabled}
        onPressIn={pressIn} onPress={(e) => press(period, e)}
        style={({ pressed }) => [
          s.segment,
          wrap && s.segmentWrapped,
          selected ? s.segmentSelected : pressed && s.segmentPressed,
        ]}>
        <Text numberOfLines={1} style={[s.label, selected && s.labelSelected]}>{period}</Text>
      </Pressable>;
    })}
  </View>;
}

const s = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: '#E9F0F8',
    borderRadius: 16,
    padding: 4,
    gap: 4,
  },
  trackWrapped: { flexWrap: 'wrap' },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentWrapped: { flexGrow: 1, flexBasis: '46%' },
  segmentPressed: { backgroundColor: 'rgba(255,255,255,0.5)' },
  segmentSelected: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(23,36,59,0.06)',
    boxShadow: '0px 2px 8px rgba(23,36,59,0.09), 0px 1px 2px rgba(23,36,59,0.04)',
  },
  label: { color: '#526075', fontSize: 14.5, lineHeight: 20, fontWeight: '500' },
  labelSelected: { color: qingshi.action, fontWeight: '700' },
});
