import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import mascot from '../../../assets/brand/mascot.json';
import { colors } from '../qingshi/index.tsx';
import { useMoonlight } from './theme.tsx';
import { useMascotForeground } from './useMascotForeground.ts';

/**
 * AI 入口的统一外观：App 吉祥物的脸——白色头盔、墨蓝面罩、两道眯眼笑的白色弧线，平滑矢量画法。
 * 颜色只用页面已有的白卡片和墨蓝（与「全部」胶囊、底栏「+」同色），投影与浮层同族的冷调中性色。
 */
export const aiOrbShadow = '0px 2px 6px rgba(16,24,40,0.08), 0px 12px 28px rgba(16,24,40,0.16)';
const { helmet: { top: helmetTop, bottom: helmetBottom, ...helmet }, rim,
  visor: { top: visorTop, bottom: visorBottom, ...visor }, eyes: smileEyes } = mascot;
/**
 * 坐标按 100×100 的头盔画：面罩中心在 53，眼睛中心在 (37.5, 54) 和 (62.5, 54)，眼距 25。
 * 每个表情都是同一支白色圆头笔画出来的两只眼睛，全部落在 44–64 的眼睛条带里。
 */
export const AI_FACES = {
  /** 默认：眯眼笑。 */
  smile: smileEyes.smile,
  /** 睁眼：两颗竖着的胶囊。 */
  open: ['M37.5 50v8', 'M62.5 50v8'],
  /** 开心到挤眼：＞ ＜。 */
  squint: ['M32 49l9 5-9 5', 'M68 49l-9 5 9 5'],
  /** 惊讶：两只圆眼。 */
  wide: ['M37.5 49.5a4.5 4.5 0 1 0 .01 0Z', 'M62.5 49.5a4.5 4.5 0 1 0 .01 0Z'],
  /** 犯困：两道平线。 */
  sleepy: ['M31 56h13', 'M56 56h13'],
  /** 眼睛放光：两个十字星。 */
  sparkle: ['M37.5 48v12M31.5 54h12', 'M62.5 48v12M56.5 54h12'],
  /** 俏皮笑眼：一侧笑弧略高。 */
  grin: ['M29 57q8-11 16-1', 'M55 56q8-8 16 1'],
} as const;
export type AiFace = keyof typeof AI_FACES;
export const AI_ACTS = ['blink', 'doubleBlink', 'glance', 'wink', 'giggle', 'surprise', 'sparkle', 'doze', 'nod', 'tilt', 'grin'] as const;
export type AiAct = typeof AI_ACTS[number];

export function nextAiAct(last: AiAct | undefined, random: () => number = Math.random): AiAct {
  const choices = last ? AI_ACTS.filter(act => act !== last) : AI_ACTS;
  return choices[Math.floor(random() * choices.length)]!;
}

/** 眼睛单独一层，只截 44–64 这一条，绕自身中心做 scaleY 就是眨眼。 */
const EYE_TOP = 44, EYE_BAND = 20;

/**
 * 只负责外观，可点击由调用方的 Pressable 包住。
 * blink：隔一阵随机做一个小动作（减少动态效果时静止，保持笑眼）；
 * 头盔本身不动（它就是按钮），动的是头盔里的面罩和眼睛。pressed：按下时眼睛压扁。
 * solid 是墨蓝实心圆，给需要白色前景的小控件（输入框里的发送钮），此时画 children 而不画脸。
 * shadow=false 用在被别的容器托住的场合。
 */
export function AiOrb({ size, shadow = true, solid = false, blink = false, pressed = false, children }: {
  size: number; shadow?: boolean; solid?: boolean; blink?: boolean; pressed?: boolean; children?: ReactNode;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { reduceMotion } = useMoonlight();
  const foreground = useMascotForeground(!solid && (blink || pressed) && !reduceMotion);
  const animateFace = !solid && blink && foreground && !reduceMotion;
  const lastAct = useRef<AiAct | undefined>(undefined);
  const pressTarget = useRef(1);
  const [lid] = useState(() => new Animated.Value(1));
  const [rightLid] = useState(() => new Animated.Value(1));
  const [press] = useState(() => new Animated.Value(1));
  // 面罩（头）的位移、歪头角度、缩放，和眼睛在面罩里的左右视线；位移单位是 100 坐标系里的 1 格。
  const [head] = useState(() => new Animated.Value(0));
  const [bob] = useState(() => new Animated.Value(0));
  const [tilt] = useState(() => new Animated.Value(0));
  const [pop] = useState(() => new Animated.Value(1));
  const [gaze] = useState(() => new Animated.Value(0));
  const [face, setFace] = useState<AiFace>('smile');
  const r = size / 2, unit = size / 100;
  const eyeHeight = size * EYE_BAND / 100;
  const eyes = AI_FACES[animateFace ? face : 'smile'];
  const strokeWidth = Math.max(smileEyes.strokeWidth, 240 / size);

  useEffect(() => {
    if (!animateFace) return;
    type Step = Animated.CompositeAnimation | (() => void) | number;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: Animated.CompositeAnimation | undefined;
    const to = (value: Animated.Value, toValue: number, duration: number) => Animated.timing(value, {
      toValue, duration, easing: Easing.inOut(Easing.quad), isInteraction: false, useNativeDriver: process.env.EXPO_OS !== 'web',
    });
    const all = Animated.parallel;
    // 在闭眼时换表情，重新睁眼时同步做面罩的小动作。
    const swap = (next: AiFace, ...along: Animated.CompositeAnimation[]): Step[] => [to(lid, 0.1, 75), () => setFace(next), all([to(lid, 1, 120), ...along])];
    const blinkOnce = () => [to(lid, 0.1, 70), to(lid, 1, 110)];
    const look = (side: number, duration: number) => all([to(gaze, side * 3, duration), to(head, side * 5, duration)]);
    const direction = () => Math.random() < 0.5 ? -1 : 1;
    const scripts: Record<AiAct, () => Step[]> = {
      blink: blinkOnce,
      doubleBlink: () => [...blinkOnce(), 65, ...blinkOnce()],
      glance: () => {
        const side = direction();
        return [...swap('open', look(side, 230)), 210, look(-side, 300), 210, ...swap('smile', look(0, 220))];
      },
      wink: () => [to(rightLid, 0.1, 100), 160, to(rightLid, 1, 150)],
      giggle: () => [...swap('squint', to(bob, -2, 180)), 360, ...swap('smile', to(bob, 0, 180))],
      surprise: () => [...swap('wide', to(pop, 1.035, 150)), 420, ...swap('smile', to(pop, 1, 200))],
      sparkle: () => [...swap('sparkle'), to(lid, 0.7, 130), to(lid, 1, 150), 280, ...swap('smile')],
      doze: () => [...swap('sleepy', to(bob, 5, 490)), 330, ...swap('smile', to(bob, 0, 300))],
      nod: () => [to(bob, 4, 200), 80, to(bob, 0, 240)],
      tilt: () => [to(tilt, direction() * 6, 240), 300, to(tilt, 0, 260)],
      grin: () => [...swap('grin', to(tilt, direction() * 3, 200)), 420, ...swap('smile', to(tilt, 0, 200))],
    };
    const play = (steps: Step[], done: () => void) => {
      let index = 0;
      const next = () => {
        if (cancelled) return;
        const step = steps[index++];
        if (step === undefined) { done(); return; }
        if (typeof step === 'number') { timer = setTimeout(next, step); return; }
        if (typeof step === 'function') { step(); next(); return; }
        running = step;
        step.start(({ finished }) => {
          running = undefined;
          if (finished) next();
        });
      };
      next();
    };
    const schedule = () => {
      const delay = lastAct.current ? 6000 + Math.random() * 6000 : 5000 + Math.random() * 3000;
      timer = setTimeout(() => {
        if (cancelled) return;
        const act = nextAiAct(lastAct.current);
        lastAct.current = act;
        play(scripts[act](), schedule);
      }, delay);
    };
    schedule();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      running?.stop();
      lid.setValue(1); rightLid.setValue(1); head.setValue(0); bob.setValue(0); tilt.setValue(0); pop.setValue(1); gaze.setValue(0);
      setFace('smile');
    };
  }, [animateFace, lid, rightLid, head, bob, tilt, pop, gaze]);

  useEffect(() => {
    const toValue = pressed ? 0.72 : 1;
    const changed = pressTarget.current !== toValue;
    pressTarget.current = toValue;
    if (!changed || !foreground || reduceMotion || solid) { press.setValue(toValue); return; }
    const animation = Animated.timing(press, { toValue, duration: 110, easing: Easing.out(Easing.quad),
      isInteraction: false, useNativeDriver: process.env.EXPO_OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [foreground, pressed, reduceMotion, press, solid]);

  return <View style={{ width: size, height: size, borderRadius: r, alignItems: 'center', justifyContent: 'center', boxShadow: shadow ? aiOrbShadow : undefined }}>
    <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
      {solid ? <Circle cx={50} cy={50} r={50} fill={colors.text} /> : <>
        <Defs>
          <LinearGradient id={`helmet${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={helmetTop} />
            <Stop offset="1" stopColor={helmetBottom} />
          </LinearGradient>
        </Defs>
        <Circle {...helmet} fill={`url(#helmet${id})`} />
        <Circle {...helmet} r={rim.r} fill="none" stroke={visorBottom} strokeOpacity={rim.opacity} strokeWidth={100 / size} />
      </>}
    </Svg>
    {solid ? <View style={{ zIndex: 1 }}>{children}</View>
      // 网页端绝对定位的底图会盖在普通子元素上面，前景显式抬高一层。面罩和眼睛一起动，眼睛在面罩里再多挪一点，像头在头盔里转。
      : <Animated.View style={{ position: 'absolute', zIndex: 1, left: 0, top: 0, width: size, height: size, transform: [
        { translateX: Animated.multiply(head, unit) }, { translateY: Animated.multiply(bob, unit) },
        { rotate: tilt.interpolate({ inputRange: [-6, 6], outputRange: ['-6deg', '6deg'] }) }, { scale: pop },
      ] }}>
        <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
          <Defs>
            <LinearGradient id={`visor${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={visorTop} />
              <Stop offset="1" stopColor={visorBottom} />
            </LinearGradient>
          </Defs>
          <Rect {...visor} fill={`url(#visor${id})`} />
        </Svg>
        <Animated.View style={{ position: 'absolute', left: 0, top: size * EYE_TOP / 100, width: size, height: eyeHeight, transform: [{ translateX: Animated.multiply(gaze, unit) }, { scaleY: Animated.multiply(lid, press) }] }}>
          <Svg width={r} height={eyeHeight} viewBox={`0 ${EYE_TOP} 50 ${EYE_BAND}`} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
            <Path d={eyes[0]} fill="none" stroke={smileEyes.color} strokeWidth={strokeWidth} strokeLinecap="round" />
          </Svg>
          <Animated.View style={{ position: 'absolute', left: r, top: 0, transform: [{ scaleY: rightLid }] }}>
            <Svg width={r} height={eyeHeight} viewBox={`50 ${EYE_TOP} 50 ${EYE_BAND}`} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
              <Path d={eyes[1]} fill="none" stroke={smileEyes.color} strokeWidth={strokeWidth} strokeLinecap="round" />
            </Svg>
          </Animated.View>
        </Animated.View>
      </Animated.View>}
  </View>;
}
