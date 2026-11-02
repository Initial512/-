import { useEffect, useId, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type TextProps } from 'react-native';
import Svg, { Circle, Path, Defs, Line, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useMoonlight } from '../moonlight/theme.tsx';

/** Always render the system fallback while the bundled figure font is loading. */
export function NumberText({ value, decimals = 0, grouped = false, children, style, ...props }: TextProps & { value: number | null | undefined; decimals?: number; grouped?: boolean }) {
  const { reduceMotion, numberFontLoaded } = useMoonlight();
  const [display, setDisplay] = useState(value ?? 0);
  useEffect(() => {
    if (value == null || reduceMotion) return;
    const progress = new Animated.Value(0);
    const listener = progress.addListener(({ value: fraction }) => setDisplay(value * fraction));
    const animation = Animated.timing(progress, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => { animation.stop(); progress.removeListener(listener); };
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
      <Rect y={12} width={width} height={10} rx={5} fill="#F0F3F7" />
      {value !== null ? <><Rect y={12} width={x} height={10} rx={5} fill={`url(#${id})`} /><Line x1={x} x2={x} y1={0} y2={34} stroke="#B9D7FF" strokeWidth={1} /></> : null}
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

/** Small filled welcome symbols, using the same solid SVG treatment as the Orea visuals. */
export function WelcomeSymbol({ name, color, size = 20 }: { name: 'camera' | 'lock' | 'heart' | 'key'; color: string; size?: number }) {
  const paths = {
    camera: 'M8 4h8l2 3h3a2 2 0 0 1 2 2v11H1V9a2 2 0 0 1 2-2h3l2-3Zm4 5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm0 2a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
    lock: 'M6 10V7a6 6 0 0 1 12 0v3h1a2 2 0 0 1 2 2v9H3v-9a2 2 0 0 1 2-2h1Zm3 0h6V7a3 3 0 0 0-6 0v3Zm3 4a2 2 0 0 0-1 3.73V19h2v-1.27A2 2 0 0 0 12 14Z',
    heart: 'M12 21C9 18 2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-7 10-10 13Z',
    key: 'M8 2a7 7 0 1 0 4.9 12L16 17v3h3v3h4v-6l-9-9A7 7 0 0 0 8 2Zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
  };
  return <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}><Path d={paths[name]} fill={color} fillRule="evenodd" /></Svg>;
}
export function WelcomeBrand() {
  return <View accessible={false} style={{ width: 48, height: 48 }}><Svg width={48} height={48} viewBox="0 0 48 48"><Circle cx={24} cy={24} r={24} fill="#417FE8" /><Path d="M24 35C20 31 12 26 12 20a7 7 0 0 1 12-4 7 7 0 0 1 12 4c0 6-8 11-12 15Z" fill="white" /></Svg></View>;
}
