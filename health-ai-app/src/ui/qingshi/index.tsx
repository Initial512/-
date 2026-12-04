import { useEffect, useId, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useMoonlight } from '../moonlight/theme.tsx';

// Qingshi light / solid surface tokens. Historical import path is kept for compatibility.
export const colors = {
  background: '#F6F9FC', surface: '#FFFFFF', surfaceRaised: '#EFF5FB',
  // muted 由 #697588 微调到 #5F6B7E：放在页面渐变顶部（#DDEEFF）也有 4.5:1。
  text: '#17243B', muted: '#5F6B7E', subtle: '#5F6B7E', border: '#EAF0F5',
  blue: '#417FE8', mistBlue: '#4A729B', lavender: '#9B77E7', gold: '#EEA24B', sage: '#32B982',
  carbs: '#32B982', fat: '#417FE8', protein: '#F5A524', calorie: '#FF7058', action: '#245FAF', error: '#B83D45',
  // 控件描边比卡片边线深一级；不可用 / 未来日期的灰；选中指示器底色；危险操作的淡底。
  control: '#DCE3EC', disabled: '#9AA6B6', selected: '#E7EEF7', dangerTint: '#FBEDEE',
  // 卡片 1px 边：与首页营养卡同一条。
  cardEdge: 'rgba(23,36,59,0.05)',
  // 超出目标的提醒色：焦橙，白底上 5:1（原来的亮琥珀只有 2:1，大字也不够）；淡底给提示条。进度条空轨道。
  warn: '#B4530A', warnTint: '#FDF2E4', track: '#EEF2F7',
} as const;
export const mistBlueTheme = {
  primary: colors.mistBlue,
  pressed: '#3F6488',
  disabled: '#A9BCD0',
  text: '#24364B',
  secondary: '#697C90',
  placeholder: '#65758A',
  input: colors.surface,
  border: '#D5E0EA',
  focus: '#7298BF',
} as const;
// Includes the 52 dp targets, vertical padding and border; safe-area inset is added by callers.
export const tabBarHeight = 60;
export const radius = { sm: 12, md: 18, card: 18, pill: 999 } as const;
export const motion = { quick: 140, entrance: 360, ring: 600 } as const;
// 一级页标题（首页 / 饮食 / 我的）：32/700，字距收紧约 -0.02em，和营养卡数字的紧字距一致。
/** 四个主页面左上角的页名：底栏已经写着当前页，这里只做一行 22 的小标题，和右侧的控件同处一行（行高 44，离状态栏 8）。 */
export const rootTitleStyle = { color: colors.text, fontSize: 22, lineHeight: 30, fontWeight: '700' as const, letterSpacing: -0.3 };
export const shadow = '0px 1px 2px rgba(16,24,40,0.04), 0px 8px 24px rgba(16,24,40,0.06)';
export const quietCardShadow = '0px 2px 8px rgba(16,24,40,0.05)';
/** 真正浮起来的东西（确认框、多选底栏）。 */
export const shadowFloat = '0px 2px 6px rgba(16,24,40,0.06), 0px 16px 40px rgba(16,24,40,0.14)';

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
export function FadeIn({ children, delay = 0, style, onEntered }: {
  children: ReactNode; delay?: number; style?: StyleProp<ViewStyle>; onEntered?: () => void;
}) {
  const { reduceMotion } = useMoonlight();
  const [progress] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      onEntered?.();
      return;
    }
    const animation = Animated.timing(progress, { toValue: 1, delay, duration: motion.entrance, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start(onEntered ? ({ finished }) => { if (finished) onEntered(); } : undefined);
    return () => animation.stop();
  }, [delay, onEntered, progress, reduceMotion]);
  return <Animated.View style={[style, { opacity: reduceMotion ? 1 : progress,
    transform: [{ translateY: reduceMotion ? 0 : progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>{children}</Animated.View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.cardEdge, borderWidth: 1, borderRadius: radius.card, padding: 20, boxShadow: shadow },
  section: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionTitle: { color: colors.text, fontSize: 19, lineHeight: 26, fontWeight: '700' },
  caption: { color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 4 },
  action: { color: colors.action, fontSize: 14 },
});
