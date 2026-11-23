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
/**
 * 小动作：表情和身体动作成对出现，一次只演一个。
 * glance 睁眼左右张望；wink 歪头眨单眼；giggle 挤眼偷笑、一颠一颠；surprise 瞪圆眼一缩；sparkle 眼睛放光闪两下；
 * doze 打瞌睡（点头下沉，然后惊醒甩头）。
 */
export const AI_ACTS = ['glance', 'wink', 'giggle', 'surprise', 'sparkle', 'doze'] as const;
export type AiSmallAct = typeof AI_ACTS[number];
/** 一拍做什么：眨眼、连眨两下，或者一个小动作。 */
export type AiAct = 'blink' | 'doubleBlink' | AiSmallAct;
/**
 * 决定下一拍：小动作之间至少隔一次眨眼，同一个小动作不连着做两次；
 * 平时多半只是眨眼（偶尔连眨），其余时候在小动作里随机挑一个。
 */
export function nextAiAct(last: AiAct, lastSmall: AiSmallAct | undefined, random: () => number = Math.random): AiAct {
  if (last !== 'blink' && last !== 'doubleBlink') return 'blink';
  const roll = random();
  if (roll < 0.4) return 'blink';
  if (roll < 0.52) return 'doubleBlink';
  const others = AI_ACTS.filter(act => act !== lastSmall);
  return others[Math.floor(random() * others.length)] ?? 'blink';
}
/** 眼睛单独一层，只截 44–64 这一条，绕自身中心做 scaleY 就是眨眼。 */
const EYE_TOP = 44, EYE_BAND = 20;

/**
 * 只负责外观，可点击由调用方的 Pressable 包住。
 * blink：活起来——面罩随呼吸轻微起伏，眼睛不定时眨，隔一阵做一个小动作（减少动态效果时静止，保持笑眼）；
 * 头盔本身不动（它就是按钮），动的是头盔里的面罩和眼睛。pressed：按下时眼睛压扁。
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
  // 面罩（头）的位移、歪头角度、缩放、呼吸，和眼睛在面罩里的左右视线；位移单位是 100 坐标系里的 1 格。
  const [head] = useState(() => new Animated.Value(0));
  const [bob] = useState(() => new Animated.Value(0));
  const [tilt] = useState(() => new Animated.Value(0));
  const [pop] = useState(() => new Animated.Value(1));
  const [breath] = useState(() => new Animated.Value(1));
  const [gaze] = useState(() => new Animated.Value(0));
  const [face, setFace] = useState<AiFace>('smile');
  const r = size / 2, unit = size / 100;

  useEffect(() => {
    if (!blink || reduceMotion) return;
    type Step = Animated.CompositeAnimation | (() => void);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: Animated.CompositeAnimation | undefined;
    const to = (value: Animated.Value, toValue: number, duration: number) => Animated.timing(value, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: process.env.EXPO_OS !== 'web' });
    const spring = (value: Animated.Value, toValue: number) => Animated.spring(value, { toValue, speed: 18, bounciness: 10, useNativeDriver: process.env.EXPO_OS !== 'web' });
    const all = Animated.parallel, wait = Animated.delay;
    // 闭眼的瞬间换表情，睁开时已经是新的，不需要路径之间的变形；along 是跟着睁眼一起发生的身体动作。
    const swap = (next: AiFace, ...along: Animated.CompositeAnimation[]): Step[] => [to(lid, 0.1, 80), () => setFace(next), all([to(lid, 1, 120), ...along])];
    // 面罩是 62×40 的胶囊，在半径 50 的头盔里左右能挪 ±13、往下能沉 16 左右而不碰边；下面的位移都在这个范围内。
    const look = (side: number, duration: number) => all([to(gaze, side * 5, duration), to(head, side * 12, duration + 60), to(tilt, side * 4, duration + 60)]);
    const scripts: Record<AiAct, () => Step[]> = {
      blink: () => [to(lid, 0.1, 80), to(lid, 1, 120)],
      doubleBlink: () => [to(lid, 0.1, 70), to(lid, 1, 90), wait(80), to(lid, 0.1, 70), to(lid, 1, 120)],
      // 整块面罩滑到一侧瞅一眼，再滑到另一侧，眼睛比面罩先到、多挪一点。
      glance: () => {
        const side = Math.random() < 0.5 ? -1 : 1;
        return [...swap('open'), wait(120), look(side, 260), wait(560), look(-side, 360), wait(680), look(0, 280), ...swap('smile')];
      },
      wink: () => [...swap('wink', spring(tilt, 9), spring(head, 5), spring(bob, -4)), wait(650), ...swap('smile', spring(tilt, 0), spring(head, 0), spring(bob, 0))],
      giggle: () => [...swap('squint'), to(bob, -6, 120), to(bob, 0, 120), to(bob, -6, 120), to(bob, 0, 120), to(bob, -4, 110), to(bob, 0, 130), wait(350), ...swap('smile')],
      surprise: () => [...swap('wide', spring(pop, 1.1), spring(bob, -9)), wait(750), to(lid, 0.1, 70), to(lid, 1, 90), wait(350), ...swap('smile', spring(pop, 1), spring(bob, 0))],
      sparkle: () => [...swap('sparkle', spring(pop, 1.08), spring(bob, -5)), to(lid, 0.55, 150), to(lid, 1, 150), to(lid, 0.55, 150), to(lid, 1, 150), wait(450), ...swap('smile', spring(pop, 1), spring(bob, 0))],
      doze: () => [
        // 头慢慢歪着往下沉，撑起来一点，再一点头沉得更低。
        ...swap('sleepy'), all([to(bob, 10, 1500), to(tilt, 8, 1500), to(head, 3, 1500)]), wait(250), to(bob, 6, 600), all([to(bob, 15, 1100), to(tilt, 10, 1100)]), wait(600),
        // 惊醒：不眨眼直接瞪圆，一下弹回上面，左右甩两下头，像是不知道发生了什么。
        () => setFace('wide'), all([spring(bob, -7), spring(tilt, 0), spring(head, 0), spring(pop, 1.08)]), wait(300),
        to(head, -9, 90), to(head, 9, 140), to(head, -6, 120), to(head, 0, 100), wait(300), ...swap('smile', spring(pop, 1), spring(bob, 0)),
      ],
    };
    const play = (steps: Step[], done: () => void) => {
      let index = 0;
      const next = () => {
        if (cancelled) return;
        const step = steps[index++];
        if (!step) { done(); return; }
        if (typeof step === 'function') { step(); next(); return; }
        running = step;
        step.start(({ finished }) => { if (finished) next(); });
      };
      next();
    };
    let last: AiAct = 'blink', lastSmall: AiSmallAct | undefined;
    const beat = (act: AiAct) => play(scripts[act](), () => {
      const blinked = act === 'blink' || act === 'doubleBlink';
      last = act;
      if (act !== 'blink' && act !== 'doubleBlink') lastSmall = act;
      // 间隔不等长：眨眼之后多数很快有下一拍、偶尔发呆很久；做完动作先歇一会儿。
      timer = setTimeout(() => beat(nextAiAct(last, lastSmall)), blinked ? 1600 + Math.random() ** 2 * 4400 : 2400 + Math.random() * 2000);
    });
    // 出场（进页面、对话面板收起回来）先歪头眨个眼打招呼。
    timer = setTimeout(() => beat('wink'), 700);
    const breathing = Animated.loop(Animated.sequence([to(breath, 1.03, 1900), to(breath, 1, 1900)]));
    breathing.start();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      running?.stop();
      breathing.stop();
      lid.setValue(1); head.setValue(0); bob.setValue(0); tilt.setValue(0); pop.setValue(1); breath.setValue(1); gaze.setValue(0);
      setFace('smile');
    };
  }, [blink, reduceMotion, lid, head, bob, tilt, pop, breath, gaze]);

  useEffect(() => {
    const toValue = pressed ? 0.72 : 1;
    if (reduceMotion) { press.setValue(toValue); return; }
    const animation = Animated.spring(press, { toValue, speed: 40, bounciness: 6, useNativeDriver: process.env.EXPO_OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [pressed, reduceMotion, press]);

  return <View style={{ width: size, height: size, borderRadius: r, alignItems: 'center', justifyContent: 'center', boxShadow: shadow ? aiOrbShadow : undefined }}>
    <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
      {solid ? <Circle cx={50} cy={50} r={50} fill={colors.text} /> : <>
        <Defs>
          <LinearGradient id={`helmet${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" />
            <Stop offset="1" stopColor="#EEF3FA" />
          </LinearGradient>
        </Defs>
        <Circle cx={50} cy={50} r={50} fill={`url(#helmet${id})`} />
        <Circle cx={50} cy={50} r={49.5} fill="none" stroke={colors.text} strokeOpacity={0.08} strokeWidth={100 / size} />
      </>}
    </Svg>
    {solid ? <View style={{ zIndex: 1 }}>{children}</View>
      // 网页端绝对定位的底图会盖在普通子元素上面，前景显式抬高一层。面罩和眼睛一起动，眼睛在面罩里再多挪一点，像头在头盔里转。
      : <Animated.View style={{ position: 'absolute', zIndex: 1, left: 0, top: 0, width: size, height: size, transform: [
        { translateX: Animated.multiply(head, unit) }, { translateY: Animated.multiply(bob, unit) },
        { rotate: tilt.interpolate({ inputRange: [-1, 1], outputRange: ['-1deg', '1deg'] }) }, { scale: Animated.multiply(pop, breath) },
      ] }}>
        <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
          <Defs>
            <LinearGradient id={`visor${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#2A3A5C" />
              <Stop offset="1" stopColor={colors.text} />
            </LinearGradient>
          </Defs>
          <Rect x={19} y={33} width={62} height={40} rx={20} fill={`url(#visor${id})`} />
        </Svg>
        <Animated.View style={{ position: 'absolute', left: 0, top: size * EYE_TOP / 100, width: size, height: size * EYE_BAND / 100, transform: [{ translateX: Animated.multiply(gaze, unit) }, { scaleY: Animated.multiply(lid, press) }] }}>
          <Svg width={size} height={size * EYE_BAND / 100} viewBox={`0 ${EYE_TOP} 100 ${EYE_BAND}`} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
            <Path d={AI_FACES[blink && !reduceMotion ? face : 'smile']} fill="none" stroke="#FFFFFF" strokeWidth={Math.max(5.5, 240 / size)} strokeLinecap="round" />
          </Svg>
        </Animated.View>
      </Animated.View>}
  </View>;
}
