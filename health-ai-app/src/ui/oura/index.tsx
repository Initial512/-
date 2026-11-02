import { useEffect, useId, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useMoonlight } from '../moonlight/theme.tsx';

// Orea light / solid surface tokens. Historical import path is kept for compatibility.
export const colors = {
  background: '#F6F9FC', surface: '#FFFFFF', surfaceRaised: '#EFF5FB',
  text: '#17243B', muted: '#697588', subtle: '#697588', border: '#EAF0F5',
  blue: '#417FE8', lavender: '#9B77E7', gold: '#EEA24B', sage: '#32B982',
  carbs: '#32B982', fat: '#417FE8', protein: '#F5A524', calorie: '#FF7058', action: '#245FAF', error: '#B83D45',
} as const;
// Includes the 52 dp targets, vertical padding and border; safe-area inset is added by callers.
export const tabBarHeight = 70;
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, section: 40 } as const;
export const radius = { sm: 12, md: 18, card: 18, pill: 999 } as const;
export const motion = { quick: 140, entrance: 360, ring: 600 } as const;
export const rootTitleStyle = { color: colors.text, fontSize: 32, lineHeight: 42, fontWeight: '700' as const };
export const typography = { label: 11, caption: 13, body: 15, title: 24, display: 48 } as const;
export const shadow = '0px 1px 2px rgba(16,24,40,0.04), 0px 8px 24px rgba(16,24,40,0.06)';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
/** value is a fraction in [0, 1]; null means unknown, not zero. */
export function ScoreRing({ value, size = 180, strokeWidth = 6, color = colors.blue, children, accessibilityLabel }: {
  value: number | null; size?: number; strokeWidth?: number; color?: string; children?: ReactNode; accessibilityLabel?: string;
}) {
  const { reduceMotion } = useMoonlight();
  const [progress] = useState(() => new Animated.Value(0));
  const id = `ring${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const safeValue = value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(1, value));
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  useEffect(() => {
    if (!reduceMotion) progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: safeValue, duration: reduceMotion ? 0 : motion.ring, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [progress, reduceMotion, safeValue]);
  return <View accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={color} stopOpacity="0.72" /><Stop offset="1" stopColor={color} /></LinearGradient></Defs>
      <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeOpacity={0.12} strokeWidth={strokeWidth} />
      {value !== null && safeValue > 0 ? <AnimatedCircle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={strokeWidth} strokeLinecap="round" strokeDasharray={`${circumference} ${circumference}`} strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [circumference, 0] })} rotation="-90" origin={`${size / 2}, ${size / 2}`} /> : null}
    </Svg>
    {children}
  </View>;
}

export function Card({ children, style, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string }) {
  const { reduceMotion } = useMoonlight();
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => () => scale.stopAnimation(), [scale]);
  const press = (toValue: number) => {
    scale.stopAnimation();
    if (reduceMotion) { scale.setValue(1); return; }
    Animated.spring(scale, { toValue, speed: 28, bounciness: 4, useNativeDriver: true }).start();
  };
  const base: StyleProp<ViewStyle> = [styles.card, style];
  return onPress ? <AnimatedPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} onPressIn={() => press(0.97)} onPressOut={() => press(1)} style={[base, { transform: [{ scale }] }]}>{children}</AnimatedPressable> : <View style={base}>{children}</View>;
}
export function SectionHeader({ title, eyebrow, action, onAction }: { title: string; eyebrow?: string; action?: string; onAction?: () => void }) {
  return <View style={styles.section}><View style={{ flex: 1 }}><Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>{eyebrow ? <Text style={styles.caption}>{eyebrow}</Text> : null}</View>{action && onAction ? <Pressable accessibilityRole="button" onPress={onAction} hitSlop={10}><Text style={styles.action}>{action}</Text></Pressable> : null}</View>;
}
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const { reduceMotion } = useMoonlight();
  const [progress] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => { const animation = Animated.timing(progress, { toValue: 1, delay: reduceMotion ? 0 : delay, duration: reduceMotion ? 0 : motion.entrance, easing: Easing.out(Easing.cubic), useNativeDriver: true }); animation.start(); return () => animation.stop(); }, [delay, progress, reduceMotion]);
  return <Animated.View style={[style, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>{children}</Animated.View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: 'rgba(23,36,59,0.05)', borderWidth: 1, borderRadius: radius.card, padding: 20, boxShadow: shadow },
  section: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionTitle: { color: colors.text, fontSize: 19, lineHeight: 26, fontWeight: '700' },
  caption: { color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 4 },
  action: { color: colors.action, fontSize: 14 },
});
