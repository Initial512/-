import { useEffect, useId, useState, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors } from '../qingshi/index.tsx';
import { useMoonlight } from './theme.tsx';

/**
 * AI 入口的统一外观：App 吉祥物的脸——白色头盔、墨蓝面罩、两道眯眼笑的白色弧线，平滑矢量画法。
 * 颜色只用页面已有的白卡片和墨蓝（与「全部」胶囊、底栏「+」同色），投影与浮层同族的冷调中性色。
 */
export const aiOrbShadow = '0px 2px 6px rgba(16,24,40,0.08), 0px 12px 28px rgba(16,24,40,0.16)';
/**
 * 坐标按 100×100 的头盔画：面罩中心在 53，眼睛中心在 (37.5, 54) 和 (62.5, 54)，眼距 25。
 * 每个表情都是同一支白色圆头笔画出来的两只眼睛，全部落在 44–64 的眼睛条带里。
 */
export const AI_FACES = {
  /** 默认：眯眼笑。 */
  smile: 'M30 57a8 8 0 0 1 15 0M55 57a8 8 0 0 1 15 0',
  /** 睁眼：两颗竖着的胶囊。 */
  open: 'M37.5 50v8M62.5 50v8',
  /** 单眼眨：左眼睁着，右眼笑。 */
  wink: 'M37.5 50v8M55 57a8 8 0 0 1 15 0',
  /** 往左看、往右看。 */
  lookLeft: 'M32 50v8M57 50v8',
  lookRight: 'M43 50v8M68 50v8',
  /** 开心到挤眼：＞ ＜。 */
  squint: 'M32 49l9 5-9 5M68 49l-9 5 9 5',
  /** 惊讶：两只圆眼。 */
  wide: 'M37.5 49.5a4.5 4.5 0 1 0 .01 0ZM62.5 49.5a4.5 4.5 0 1 0 .01 0Z',
  /** 犯困：两道平线。 */
  sleepy: 'M31 56h13M56 56h13',
  /** 眼睛放光：两个十字星。 */
  sparkle: 'M37.5 48v12M31.5 54h12M62.5 48v12M56.5 54h12',
} as const;
export type AiFace = keyof typeof AI_FACES;
const FACES = Object.keys(AI_FACES) as AiFace[];
/** 换表情：一半的时候回到默认的笑眼，其余在别的表情里随机挑一个和当前不同的。 */
export function nextAiFace(current: AiFace, random: () => number = Math.random): AiFace {
  if (current !== 'smile' && random() < 0.5) return 'smile';
  const others = FACES.filter(face => face !== current && face !== 'smile');
  return others[Math.floor(random() * others.length)] ?? 'smile';
}
/** 眼睛单独一层，只截 44–64 这一条，绕自身中心做 scaleY 就是眨眼。 */
const EYE_TOP = 44, EYE_BAND = 20;

/**
 * 只负责外观，可点击由调用方的 Pressable 包住。
 * blink：每隔几秒眨一次眼，眼睛闭上的那一下随机换一个表情（减少动态效果时静止，保持笑眼）；pressed：按下时眼睛压扁。
 * solid 是墨蓝实心圆，给需要白色前景的小控件（输入框里的发送钮），此时画 children 而不画脸。
 * shadow=false 用在被别的容器托住的场合。
 */
export function AiOrb({ size, shadow = true, solid = false, blink = false, pressed = false, children }: {
  size: number; shadow?: boolean; solid?: boolean; blink?: boolean; pressed?: boolean; children?: ReactNode;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { reduceMotion } = useMoonlight();
  const [lid] = useState(() => new Animated.Value(1));
  const [press] = useState(() => new Animated.Value(1));
  const [face, setFace] = useState<AiFace>('smile');
  const r = size / 2;

  useEffect(() => {
    if (!blink || reduceMotion) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let animation: Animated.CompositeAnimation | undefined;
    const close = (toValue: number, duration: number) => Animated.timing(lid, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const schedule = () => {
      timer = setTimeout(() => {
        // 闭眼的瞬间换表情，睁开时已经是新的，不需要路径之间的变形。
        animation = close(0.1, 80);
        animation.start(({ finished }) => {
          if (!finished) return;
          setFace(current => nextAiFace(current));
          animation = close(1, 120);
          animation.start(result => { if (result.finished) schedule(); });
        });
      }, 3000 + Math.random() * 3000);
    };
    schedule();
    return () => { clearTimeout(timer); animation?.stop(); lid.setValue(1); };
  }, [blink, reduceMotion, lid]);

  useEffect(() => {
    const toValue = pressed ? 0.72 : 1;
    if (reduceMotion) { press.setValue(toValue); return; }
    const animation = Animated.spring(press, { toValue, speed: 40, bounciness: 6, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [pressed, reduceMotion, press]);

  return <View style={{ width: size, height: size, borderRadius: r, alignItems: 'center', justifyContent: 'center', boxShadow: shadow ? aiOrbShadow : undefined }}>
    <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }} accessible={false}>
      {solid ? <Circle cx={50} cy={50} r={50} fill={colors.text} /> : <>
        <Defs>
          <LinearGradient id={`helmet${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" />
            <Stop offset="1" stopColor="#EEF3FA" />
          </LinearGradient>
          <LinearGradient id={`visor${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#2A3A5C" />
            <Stop offset="1" stopColor={colors.text} />
          </LinearGradient>
        </Defs>
        <Circle cx={50} cy={50} r={50} fill={`url(#helmet${id})`} />
        <Circle cx={50} cy={50} r={49.5} fill="none" stroke={colors.text} strokeOpacity={0.08} strokeWidth={100 / size} />
        <Rect x={19} y={33} width={62} height={40} rx={20} fill={`url(#visor${id})`} />
      </>}
    </Svg>
    {solid ? <View style={{ zIndex: 1 }}>{children}</View>
      // 网页端绝对定位的底图会盖在普通子元素上面，前景显式抬高一层。
      : <Animated.View style={{ position: 'absolute', zIndex: 1, left: 0, top: size * EYE_TOP / 100, width: size, height: size * EYE_BAND / 100, transform: [{ scaleY: Animated.multiply(lid, press) }] }}>
        <Svg width={size} height={size * EYE_BAND / 100} viewBox={`0 ${EYE_TOP} 100 ${EYE_BAND}`} accessible={false}>
          <Path d={AI_FACES[blink && !reduceMotion ? face : 'smile']} fill="none" stroke="#FFFFFF" strokeWidth={Math.max(5.5, 240 / size)} strokeLinecap="round" />
        </Svg>
      </Animated.View>}
  </View>;
}
