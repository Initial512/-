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
    const spring = Animated.spring(x, { toValue: target, speed: 28, bounciness: 0, useNativeDriver: true });
    spring.start();
    return () => spring.stop();
  }, [index, segment, reduceMotion, x]);
  return <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={[s.track, style]}>
    {segment > 0 ? <Animated.View pointerEvents="none" style={[s.thumb, { width: segment, transform: [{ translateX: x }] }]} /> : null}
    {options.map(option => {
      const selected = option.key === value;
      return <Pressable key={option.key} accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ selected }}
        onPress={() => { if (!selected) onChange(option.key); }} style={[s.segment, selected && segment === 0 && s.fallbackSelected]}>
        <Text numberOfLines={1} style={[s.label, selected && s.selected]}>{option.label}</Text>
      </Pressable>;
    })}
  </View>;
}

const s = StyleSheet.create({
  track: { flexDirection: 'row', minHeight: 54, padding: PAD, borderRadius: 22, backgroundColor: colors.selected },
  // 滑块：白底 + 卡片边，靠和轨道的色阶分开，不加阴影。
  thumb: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, borderRadius: 19, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardEdge },
  segment: { flex: 1, minHeight: 48, borderRadius: 22, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  // 未选中的字也用墨色：次文字色放在浅蓝轨道上不到 4.5:1。选中态由白色滑块 + 字重表示。
  label: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  selected: { fontWeight: '600' },
  fallbackSelected: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardEdge },
});
