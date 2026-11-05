import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useMoonlight } from '../../moonlight/theme.tsx';
import { colors } from '../index.tsx';

const PAD = 3;

/** 分段切换：浅灰轨道 + 白色胶囊，切换时胶囊滑过去。每段至少 44 高。 */
export function SegmentedControl<K extends string>({ options, value, onChange, style }: {
  options: readonly { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { reduceMotion } = useMoonlight();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex(o => o.key === value));
  const segment = width > 0 ? (width - PAD * 2) / options.length : 0;
  const [x] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const target = index * segment;
    if (reduceMotion || segment === 0) { x.setValue(target); return; }
    const spring = Animated.spring(x, { toValue: target, speed: 22, bounciness: 3, useNativeDriver: true });
    spring.start();
    return () => spring.stop();
  }, [index, segment, reduceMotion, x]);
  return <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={[s.track, style]}>
    {segment > 0 ? <Animated.View pointerEvents="none" style={[s.thumb, { width: segment, transform: [{ translateX: x }] }]} /> : null}
    {options.map(option => {
      const selected = option.key === value;
      return <Pressable key={option.key} accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ selected }}
        onPress={() => { if (!selected) onChange(option.key); }} style={s.segment}>
        <Text numberOfLines={1} style={[s.label, selected && s.selected]}>{option.label}</Text>
      </Pressable>;
    })}
  </View>;
}

const s = StyleSheet.create({
  track: { flexDirection: 'row', minHeight: 44, padding: PAD, borderRadius: 22, backgroundColor: '#E9EEF5' },
  thumb: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, borderRadius: 19, backgroundColor: colors.surface, boxShadow: '0px 1px 3px rgba(23,36,59,0.10)' },
  segment: { flex: 1, minHeight: 38, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.muted, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  selected: { color: colors.text, fontWeight: '700' },
});
