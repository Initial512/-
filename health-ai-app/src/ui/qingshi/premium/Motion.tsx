import { useEffect, useId, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useMoonlight } from '../../moonlight/theme.tsx';
import { colors } from '../index.tsx';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** 等待中的单色脉冲：一个实心点 + 一圈向外散开的淡环。不用彩色光球。 */
export function PulseDot({ color = colors.blue, size = 10, accessibilityLabel }: { color?: string; size?: number; accessibilityLabel?: string }) {
  const { reduceMotion } = useMoonlight();
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) { pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  const box = size * 2.6;
  return <View accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel} accessibilityRole={accessibilityLabel ? 'progressbar' : undefined}
    style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
    {!reduceMotion ? <Animated.View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color,
      opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
      transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }} /> : null}
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
  </View>;
}

const WAVE_CELLS = [0, 1, 2].flatMap(row => [0, 1, 2].map(col => ({ row, col })));

/** AI 处理中的 3×3 单色点阵：一道亮度波沿对角线扫过。减少动态效果时静止。文字状态由调用方另写。 */
export function ThinkingWave({ color = colors.text, dot = 4, gap = 3 }: { color?: string; dot?: number; gap?: number }) {
  const { reduceMotion } = useMoonlight();
  const [wave] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) { wave.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(wave, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [wave, reduceMotion]);
  const size = dot * 3 + gap * 2;
  return <View testID="thinking-wave" accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, flexDirection: 'row', flexWrap: 'wrap', gap }}>
    {WAVE_CELLS.map(({ row, col }) => {
      // 同一条对角线（row + col 相同）同时亮；五条对角线依次错开。
      const peak = 0.2 + (row + col) * 0.13;
      return <Animated.View key={`${row}${col}`} style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color,
        opacity: reduceMotion ? 0.6 : wave.interpolate({ inputRange: [0, peak - 0.18, peak, peak + 0.18, 1], outputRange: [0.22, 0.22, 1, 0.22, 0.22] }) }} />;
    })}
  </View>;
}

/** 识别中的缩略图上扫过一道白光。盖在缩略图上，radius 跟缩略图圆角一致。 */
export function ImageShimmer({ active, radius = 14 }: { active: boolean; radius?: number }) {
  const { reduceMotion } = useMoonlight();
  const id = `shimmer${useId().replace(/\W/g, '')}`;
  const [width, setWidth] = useState(0);
  const [sweep] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active || reduceMotion || width === 0) return;
    sweep.setValue(0);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(sweep, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.delay(500),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, reduceMotion, sweep, width]);
  if (!active) return null;
  const band = Math.max(18, width * 0.5);
  return <View pointerEvents="none" accessible={false} onLayout={e => setWidth(e.nativeEvent.layout.width)}
    style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.18)' }]}>
    {!reduceMotion && width > 0 ? <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, width: band,
      transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-band, width] }) }] }}>
      <Svg width={band} height="100%"><Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.55} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
      </LinearGradient></Defs><Rect width={band} height="100%" fill={`url(#${id})`} /></Svg>
    </Animated.View> : null}
  </View>;
}

/** 成功时画出一个勾。只在 play 变成 true 时画一次。 */
export function AnimatedCheck({ size = 22, color = colors.sage, play = true }: { size?: number; color?: string; play?: boolean }) {
  const { reduceMotion } = useMoonlight();
  const LENGTH = 15;
  const [draw] = useState(() => new Animated.Value(reduceMotion || !play ? 1 : 0));
  useEffect(() => {
    if (!play) return;
    if (reduceMotion) { draw.setValue(1); return; }
    draw.setValue(0);
    const animation = Animated.timing(draw, { toValue: 1, duration: 420, delay: 80, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [draw, play, reduceMotion]);
  return <Svg width={size} height={size} viewBox="0 0 22 22" accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
    <Circle cx={11} cy={11} r={11} fill={color} />
    <AnimatedPath d="M6.2 11.4 9.6 14.6 15.8 8" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none"
      strokeDasharray={`${LENGTH} ${LENGTH}`} strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [LENGTH, 0] })} />
  </Svg>;
}

/** 滚动区底边的渐隐，让内容柔和地收进底栏。只画一条渐变，不做模糊。 */
export function EdgeFade({ height = 18, color = colors.background, style }: { height?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const id = `edge${useId().replace(/\W/g, '')}`;
  return <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', left: 0, right: 0, height }, style]}>
    <Svg width="100%" height={height}><Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor={color} stopOpacity={0} /><Stop offset="1" stopColor={color} stopOpacity={1} />
    </LinearGradient></Defs><Rect width="100%" height={height} fill={`url(#${id})`} /></Svg>
  </View>;
}
