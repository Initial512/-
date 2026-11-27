import { memo, useEffect, useId, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type TextProps } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useMoonlight } from '../moonlight/theme.tsx';

/** Always render the system fallback while the bundled figure font is loading. */
export function NumberText({ value, decimals = 0, grouped = false, animate = true, children, style, ...props }: TextProps & {
  value: number | null | undefined; decimals?: number; grouped?: boolean; animate?: boolean;
}) {
  const { reduceMotion, numberFontLoaded } = useMoonlight();
  const animateValue = animate && !reduceMotion;
  const [display, setDisplay] = useState(value ?? 0);
  // 上一次停下来的数字：值变化时从这里滚到新值，而不是每次都从 0 重新数。首次出现仍从 0 入场。
  const from = useRef(0);
  useEffect(() => {
    if (value == null || !animateValue) { if (value != null) from.current = value; return; }
    const start = from.current;
    if (start === value) { setDisplay(value); return; }
    const progress = new Animated.Value(0);
    // 跟随屏幕刷新率逐帧更新，60Hz / 120Hz 都自然顺滑；每次 setState 只重渲染当前 Text。
    // 不再使用固定台阶（8/36 阶在真机上会表现为一段一段跳数字）。
    let current = start;
    const listener = progress.addListener(({ value: fraction }) => {
      current = start + (value - start) * fraction;
      setDisplay(current);
    });
    const animation = Animated.timing(progress, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start(({ finished }) => { if (finished) { current = value; setDisplay(value); } });
    return () => { animation.stop(); progress.removeListener(listener); from.current = current; };
  }, [value, animateValue]);
  const format = (n: number) => grouped ? n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : n.toFixed(decimals);
  // 未知值的「—」用不可用灰：它是占位，不该和真实数字一样重。
  return <Text {...props} style={[style, { fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.5 }, value == null && { color: '#9AA6B6' }]}>{value == null ? '—' : format(animateValue ? display : value)}{children}</Text>;
}

export const backgroundWashTop = '#DDEEFF';

export const BackgroundWash = memo(function BackgroundWash() {
  const id = `wash${useId().replace(/\W/g, '')}`;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill} accessible={false}><Svg width="100%" height="100%"><Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={backgroundWashTop} /><Stop offset="0.55" stopColor="#F6F9FC" /><Stop offset="1" stopColor="#F6F9FC" /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#${id})`} /></Svg></View>;
});

export function EnergyBar({ value, variant = 'progress' }: { value: number | null; variant?: 'progress' | 'scale' }) {
  const id = `energy${useId().replace(/\W/g, '')}`;
  const [width, setWidth] = useState(0);
  const scale = variant === 'scale';
  const height = scale ? 24 : 34;
  const y = (height - 10) / 2;
  const x = scale ? width * (value ?? 0) : Math.max(11, Math.min(width - 11, width * (value ?? 0)));
  const gradientWidth = scale ? width : x;
  return <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height, marginTop: scale ? 0 : 14 }} accessible={false}>
    <Svg width="100%" height={height}>
      <Defs><LinearGradient id={id} x1={scale ? "1" : "0"} y1="0" x2={scale ? "0" : "1"} y2="0"><Stop offset="0" stopColor="#FF635D" /><Stop offset="0.28" stopColor="#FFA347" /><Stop offset="0.55" stopColor="#E47EEB" /><Stop offset="0.8" stopColor="#8997F5" /><Stop offset="1" stopColor="#72B6FF" /></LinearGradient></Defs>
      <Rect y={y} width={width} height={10} rx={5} fill="#EEF2F7" />
      {width > 0 && (scale || value !== null) ? <Rect y={y} width={gradientWidth} height={10} rx={5} fill={`url(#${id})`} /> : null}
    </Svg>
    {width > 0 && value !== null ? <View style={{ position: 'absolute', left: x - 10, top: (height - 20) / 2, width: 20, height: 20, borderRadius: 10, backgroundColor: scale ? '#263F62' : '#78A9FF', borderWidth: 3, borderColor: 'white', boxShadow: '0px 2px 6px rgba(65,127,232,0.24)' }} /> : null}
  </View>;
}
const BAR_HEIGHT = 25;
/** 各餐小柱：浅色整高轨道 + 实心填充。没吃的餐次留空轨道，不画虚线。数值和标签由调用方给。 */
export function MealBar({ ratio, color }: { ratio: number; color: string }) {
  const { reduceMotion } = useMoonlight();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!reduceMotion) progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: Math.max(0, Math.min(1, ratio)), duration: reduceMotion ? 0 : 600, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start(); return () => animation.stop();
  }, [ratio, progress, reduceMotion]);
  return <View accessible={false} style={{ width: 10, height: BAR_HEIGHT, borderRadius: 5, overflow: 'hidden', backgroundColor: '#EEF2F7' }}>
    <Animated.View style={{ width: 10, height: BAR_HEIGHT, borderRadius: 5, backgroundColor: color,
      transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [BAR_HEIGHT, 0] }) }] }} />
  </View>;
}
