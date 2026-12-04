import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { useMoonlight } from '../../moonlight/theme.tsx';
import { colors, radius as radii } from '../index.tsx';

/** 读取不到 300ms 就不显示占位，避免一闪而过。 */
const SKELETON_DELAY_MS = 300;
/** 内容替换占位时的淡入时长。 */
export const CONTENT_FADE_MS = 180;

/** active 持续 delay 毫秒后才变成 true；active 变回 false 立刻复位。 */
export function useDelayedFlag(active: boolean, delay = SKELETON_DELAY_MS) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setShown(true), delay);
    // 结束读取时复位，下次读取重新等 delay。
    return () => { clearTimeout(timer); setShown(false); };
  }, [active, delay]);
  return active && shown;
}

/** 单色占位块：只做透明度呼吸，不做彩色扫光。 */
export function Skeleton({ width = '100%', height, radius = 8, style }: { width?: DimensionValue; height: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const { reduceMotion } = useMoonlight();
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) { pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 720, easing: Easing.inOut(Easing.ease), useNativeDriver: process.env.EXPO_OS !== 'web' }),
      Animated.timing(pulse, { toValue: 0, duration: 720, easing: Easing.inOut(Easing.ease), useNativeDriver: process.env.EXPO_OS !== 'web' }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  return <Animated.View accessible={false} importantForAccessibility="no-hide-descendants"
    style={[{ width, height, borderRadius: radius, backgroundColor: '#EBF0F6', opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }) }, style]} />;
}

/** 内容到达时淡入，替换占位。 */
export function ContentFade({ children, style, animateOnMount = true }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; animateOnMount?: boolean;
}) {
  const { reduceMotion } = useMoonlight();
  // 入场时已显示的内容在入场结束后也无需补播。
  const [opacity] = useState(() => animateOnMount ? new Animated.Value(reduceMotion ? 1 : 0) : null);
  useEffect(() => {
    if (!opacity) return;
    const animation = Animated.timing(opacity, { toValue: 1, duration: reduceMotion ? 0 : CONTENT_FADE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: process.env.EXPO_OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [opacity, reduceMotion]);
  return <Animated.View style={[style, { opacity: opacity ?? 1 }]}>{children}</Animated.View>;
}

/** 一张记录卡的轮廓：缩略图 + 两行字。和首页「最近一餐」、饮食列表行同尺寸。 */
export function MealRowSkeleton({ thumb = 60 }: { thumb?: number }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
    <Skeleton width={thumb} height={thumb} radius={14} />
    <View style={{ flex: 1, gap: 8 }}>
      <Skeleton width="62%" height={14} />
      <Skeleton width="38%" height={12} />
    </View>
  </View>;
}

/** 读取中的记录列表占位：白卡里放 rows 行。label 给读屏用。 */
export function MealListSkeleton({ rows = 2, label, card = true }: { rows?: number; label: string; card?: boolean }) {
  const shown = useDelayedFlag(true);
  return <View accessible accessibilityLabel={label} accessibilityRole="progressbar" style={{ minHeight: 1 }}>
    {shown ? <View style={card ? { backgroundColor: colors.surface, borderRadius: radii.card, borderWidth: 1, borderColor: 'rgba(23,36,59,0.05)', padding: 20, gap: 18 } : { gap: 18 }}>
      {Array.from({ length: rows }, (_, i) => <MealRowSkeleton key={i} />)}
    </View> : null}
  </View>;
}
