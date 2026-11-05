import { useEffect, useId, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type TextProps } from 'react-native';
import Svg, { Circle, Path, Defs, Line, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useMoonlight } from '../moonlight/theme.tsx';

/** Always render the system fallback while the bundled figure font is loading. */
export function NumberText({ value, decimals = 0, grouped = false, children, style, ...props }: TextProps & { value: number | null | undefined; decimals?: number; grouped?: boolean }) {
  const { reduceMotion, numberFontLoaded } = useMoonlight();
  const [display, setDisplay] = useState(value ?? 0);
  // 上一次停下来的数字：值变化时从这里滚到新值，而不是每次都从 0 重新数。首次出现仍从 0 入场。
  const from = useRef(0);
  useEffect(() => {
    if (value == null || reduceMotion) { if (value != null) from.current = value; return; }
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
  }, [value, reduceMotion]);
  const format = (n: number) => grouped ? n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : n.toFixed(decimals);
  return <Text {...props} style={[style, { fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.5 }]}>{value == null ? '—' : format(reduceMotion ? value : display)}{children}</Text>;
}

export function BackgroundWash() {
  const id = `wash${useId().replace(/\W/g, '')}`;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill} accessible={false}><Svg width="100%" height="100%"><Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#DDEEFF" /><Stop offset="0.55" stopColor="#F6F9FC" /><Stop offset="1" stopColor="#F6F9FC" /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#${id})`} /></Svg></View>;
}

export function EnergyBar({ value }: { value: number | null }) {
  const id = `energy${useId().replace(/\W/g, '')}`;
  const [width, setWidth] = useState(310);
  const x = Math.max(11, Math.min(width - 11, width * (value ?? 0)));
  return <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height: 34, marginTop: 14 }} accessible={false}>
    <Svg width="100%" height={34}>
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#FF635D" /><Stop offset="0.28" stopColor="#FFA347" /><Stop offset="0.55" stopColor="#E47EEB" /><Stop offset="0.8" stopColor="#8997F5" /><Stop offset="1" stopColor="#72B6FF" /></LinearGradient></Defs>
      <Rect y={12} width={width} height={10} rx={5} fill="#EEF2F7" />
      {value !== null ? <><Rect y={12} width={x} height={10} rx={5} fill={`url(#${id})`} /></> : null}
    </Svg>
    {value !== null ? <View style={{ position: 'absolute', left: x - 10, top: 7, width: 20, height: 20, borderRadius: 10, backgroundColor: '#78A9FF', borderWidth: 3, borderColor: 'white', boxShadow: '0px 2px 6px rgba(65,127,232,0.24)' }} /> : null}
  </View>;
}
const AnimatedRect = Animated.createAnimatedComponent(Rect);
/** Values and labels remain provided by the existing meal-period aggregation. */
export function MealBar({ ratio, color }: { ratio: number; color: string }) {
  const { reduceMotion } = useMoonlight();
  const [progress] = useState(() => new Animated.Value(0));
  const id = `bar${useId().replace(/\W/g, '')}`;
  useEffect(() => {
    if (!reduceMotion) progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: ratio, duration: reduceMotion ? 0 : 600, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start(); return () => animation.stop();
  }, [ratio, progress, reduceMotion]);
  return <Svg width="100%" height={40} viewBox="0 0 30 40" preserveAspectRatio="xMidYMid meet" accessible={false}>
    <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={color} /><Stop offset="1" stopColor={color} stopOpacity={0.55} /></LinearGradient></Defs>
    <AnimatedRect x={9.5} y={progress.interpolate({ inputRange: [0, 1], outputRange: [38, 2] })} width={11} height={progress.interpolate({ inputRange: [0, 1], outputRange: [0, 36] })} rx={5.5} fill={`url(#${id})`} />
    <Line x1={0} x2={30} y1={38.5} y2={38.5} stroke={color} strokeOpacity={0.4} strokeWidth={1} strokeDasharray="3 2" />
  </Svg>;
}

export function WelcomeBrand() {
  return <View accessible={false} style={{ width: 48, height: 48 }}><Svg width={48} height={48} viewBox="0 0 48 48"><Circle cx={24} cy={24} r={24} fill="#417FE8" /><Path d="M24 35C20 31 12 26 12 20a7 7 0 0 1 12-4 7 7 0 0 1 12 4c0 6-8 11-12 15Z" fill="white" /></Svg></View>;
}
