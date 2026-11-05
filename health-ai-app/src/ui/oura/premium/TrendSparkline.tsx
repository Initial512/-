import { useEffect, useId, useMemo, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { useMoonlight } from '../../moonlight/theme.tsx';
import { colors } from '../index.tsx';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const BUBBLE = 96;
const PAD = { top: 16, bottom: 26, left: 3, right: 3 };

export type SparkPoint = { label: string; value: number };

/**
 * 折线趋势：入场把线「画」出来，按住可横向读数。
 * 只用 react-native-svg + Animated + PanResponder，不引入图表库。
 * value 必须是已有数值；缺失点请先在上层过滤，不要补 0。
 */
export function TrendSparkline({ points, color = '#FFA94F', height = 200, unit = 'kg', decimals = 1, caption, accessibilityLabel }: {
  points: readonly SparkPoint[];
  color?: string;
  height?: number;
  unit?: string;
  decimals?: number;
  caption?: string;
  accessibilityLabel?: string;
}) {
  const { reduceMotion } = useMoonlight();
  const gid = `spark${useId().replace(/\W/g, '')}`;
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [draw] = useState(() => new Animated.Value(0));
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const values = points.map(p => p.value);
  const rawLow = Math.min(...values);
  const rawHigh = Math.max(...values);
  const span = rawHigh - rawLow;
  const low = span < 0.4 ? rawLow - 0.2 : rawLow - span * 0.12;
  const high = span < 0.4 ? rawHigh + 0.2 : rawHigh + span * 0.12;
  const xs = points.map((_, i) => PAD.left + (points.length <= 1 ? plotW / 2 : (plotW * i) / (points.length - 1)));
  const ys = points.map(p => PAD.top + ((high - p.value) / (high - low)) * plotH);
  const line = points.map((_, i) => `${i ? 'L' : 'M'}${xs[i]!.toFixed(2)} ${ys[i]!.toFixed(2)}`).join(' ');
  const length = points.slice(1).reduce((sum, _, i) => sum + Math.hypot(xs[i + 1]! - xs[i]!, ys[i + 1]! - ys[i]!), 0);
  const last = points.length - 1;

  useEffect(() => {
    if (!reduceMotion) draw.setValue(0);
    const animation = Animated.timing(draw, { toValue: 1, duration: reduceMotion ? 0 : 900, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [draw, reduceMotion, points.length, width]);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => points.length > 1,
    onMoveShouldSetPanResponder: () => points.length > 1,
    onPanResponderGrant: event => setActive(nearestIndex(event.nativeEvent.locationX, xs)),
    onPanResponderMove: event => setActive(nearestIndex(event.nativeEvent.locationX, xs)),
    onPanResponderRelease: () => setActive(null),
    onPanResponderTerminate: () => setActive(null),
  }), [points.length, xs]);

  const tipIndex = active !== null && active >= 0 && active <= last ? active : null;
  const bubbleLeft = tipIndex === null ? 0 : Math.max(0, Math.min(width - BUBBLE, xs[tipIndex]! - BUBBLE / 2));

  return <View>
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)} accessible accessibilityLabel={
      accessibilityLabel ?? `趋势图，${points.map(p => `${p.label} ${p.value.toFixed(decimals)} ${unit}`).join('，')}`
    } style={{ height }} {...pan.panHandlers}>
      {width > 0 && points.length > 0 ? <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity="0.24" />
            <Stop offset="1" stopColor={color} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        {[0, 0.5, 1].map(t => <Line key={t} x1={PAD.left} x2={width - PAD.right} y1={PAD.top + plotH * t} y2={PAD.top + plotH * t}
          stroke={colors.border} strokeDasharray="3 4" />)}
        {points.length > 1 ? <>
          <AnimatedPath d={`${line} L${xs[last]!.toFixed(2)} ${PAD.top + plotH} L${xs[0]!.toFixed(2)} ${PAD.top + plotH} Z`} fill={`url(#${gid})`}
            opacity={draw.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0, 1] })} />
          <AnimatedPath d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
            strokeDasharray={`${length} ${length}`}
            strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [length, 0] })} />
        </> : null}
        <Circle cx={xs[last]} cy={ys[last]} r={9} fill={color} fillOpacity={0.18} />
        <AnimatedCircle cx={xs[last]} cy={ys[last]} r={4} fill={color} stroke="#FFFFFF" strokeWidth={2.5}
          opacity={draw.interpolate({ inputRange: [0, 0.85, 1], outputRange: [0, 0, 1] })} />
        {tipIndex !== null ? <>
          <Line x1={xs[tipIndex]} x2={xs[tipIndex]} y1={PAD.top - 10} y2={PAD.top + plotH} stroke="#C9D6E5" strokeWidth={1} />
          <Circle cx={xs[tipIndex]} cy={ys[tipIndex]} r={5} fill="#FFFFFF" stroke={color} strokeWidth={2.5} />
        </> : null}
      </Svg> : null}
      {tipIndex !== null ? <View pointerEvents="none" style={[s.bubble, { left: bubbleLeft, top: Math.max(0, ys[tipIndex]! - 42) }]}>
        <Text style={s.bubbleLabel}>{points[tipIndex]!.label}</Text>
        <Text style={s.bubbleValue}>{points[tipIndex]!.value.toFixed(decimals)} {unit}</Text>
      </View> : null}
    </View>
    <View style={s.axis}>{points.map((p, i) => <Text key={`${p.label}${i}`} style={s.axisLabel}>{p.label}</Text>)}</View>
    {caption ? <Text style={s.caption}>{caption}</Text> : null}
  </View>;
}

function nearestIndex(x: number, xs: readonly number[]): number {
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  xs.forEach((candidate, index) => {
    const next = Math.abs(candidate - x);
    if (next < distance) { distance = next; best = index; }
  });
  return best;
}

const s = StyleSheet.create({
  bubble: { position: 'absolute', width: BUBBLE, backgroundColor: colors.text, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 8, alignItems: 'center' },
  bubbleLabel: { fontSize: 10, lineHeight: 13, color: '#B9C6D8', fontWeight: '600' },
  bubbleValue: { fontSize: 12, lineHeight: 16, color: '#FFFFFF', fontWeight: '800', fontVariant: ['tabular-nums'] },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, paddingHorizontal: 2 },
  axisLabel: { fontSize: 10.5, lineHeight: 16, color: colors.muted },
  caption: { fontSize: 11, lineHeight: 16, color: colors.muted, marginTop: 6 },
});
