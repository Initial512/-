import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { AiOrb } from '../../ui/moonlight/AiOrb.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { useMascotForeground } from '../../ui/moonlight/useMascotForeground.ts';
import { colors } from '../../ui/qingshi/index.tsx';

type Dot = { angle: number; color: string; r: number };
// 碳水、蛋白质在外圈，脂肪在内圈：和首页三个营养素圆环同色。
const OUTER_DOTS: Dot[] = [{ angle: -38, color: colors.carbs, r: 5 }, { angle: 158, color: colors.protein, r: 4 }];
const INNER_DOTS: Dot[] = [{ angle: 62, color: colors.fat, r: 4.5 }];
const nativeDriver = process.env.EXPO_OS !== 'web';

/**
 * 欢迎页主视觉：吉祥物的脸居中，外面一圈淡白托盘、两道细轨道，三颗营养素色小点沿轨道缓慢公转（一分钟一圈）。
 * 只用页面已有的白、墨蓝和营养素色；不画光晕、不用渐变色。减少动态效果时静止。
 */
export function BrandHalo({ size, visible = true }: { size: number; visible?: boolean }) {
  const { reduceMotion } = useMoonlight();
  const foreground = useMascotForeground(visible && !reduceMotion);
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) { spin.setValue(0); return; }
    if (!visible || !foreground) return;
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 60000, easing: Easing.linear, isInteraction: false, useNativeDriver: nativeDriver }));
    loop.start();
    return () => loop.stop();
  }, [foreground, reduceMotion, spin, visible]);
  const c = size / 2;
  const outer = c - 6;
  const inner = size * 0.37;
  const orbit = (radius: number, dots: Dot[], reverse: boolean) => <Animated.View style={[StyleSheet.absoluteFill, { transform: [{
    rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', reverse ? '-360deg' : '360deg'] }),
  }] }]}>
    <Svg width={size} height={size}>
      {dots.map(dot => {
        const rad = dot.angle * Math.PI / 180;
        return <Circle key={dot.color} cx={c + radius * Math.cos(rad)} cy={c + radius * Math.sin(rad)} r={dot.r} fill={dot.color} stroke="#FFFFFF" strokeWidth={2} />;
      })}
    </Svg>
  </Animated.View>;
  return <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={c} cy={c} r={size * 0.29} fill="#FFFFFF" fillOpacity={0.55} />
      <Circle cx={c} cy={c} r={inner} fill="none" stroke={colors.text} strokeOpacity={0.07} strokeWidth={1} />
      <Circle cx={c} cy={c} r={outer} fill="none" stroke={colors.text} strokeOpacity={0.16} strokeWidth={1.2} strokeDasharray="0.1 7" strokeLinecap="round" />
    </Svg>
    {orbit(outer, OUTER_DOTS, false)}
    {orbit(inner, INNER_DOTS, true)}
    {/* 网页端绝对定位的底图会盖住普通子元素，吉祥物显式抬高一层。 */}
    <View style={{ zIndex: 1 }}><AiOrb size={Math.round(size * 0.4)} blink={visible} /></View>
  </View>;
}
