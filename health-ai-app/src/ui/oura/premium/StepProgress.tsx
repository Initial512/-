import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useMoonlight } from '../../moonlight/theme.tsx';
import { colors } from '../index.tsx';
import { Icon } from '../../moonlight/Icon.tsx';

export type StepState = 'done' | 'active' | 'pending';
export type ProgressStep = { key: string; label: string; note?: string; state: StepState };

/**
 * 识别流程的状态步骤。状态必须由现有任务状态机映射进来，
 * 不要在这里新造「快好了」这类无法验证的中间态。
 */
export function StepProgress({ steps, progress, leftNote, rightNote }: {
  steps: readonly ProgressStep[];
  /** 0–1；null 表示无法估算进度，只展示步骤。 */
  progress: number | null;
  leftNote?: string;
  rightNote?: string;
}) {
  const { reduceMotion } = useMoonlight();
  const [spin] = useState(() => new Animated.Value(0));
  const active = steps.some(step => step.state === 'active');

  useEffect(() => {
    if (reduceMotion || !active) { spin.setValue(0); return; }
    const rotate = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }));
    rotate.start();
    return () => rotate.stop();
  }, [spin, reduceMotion, active]);

  const fill = progress === null ? 0 : Math.max(0, Math.min(1, progress));
  return <View testID={progress === null ? 'step-progress-indeterminate' : 'step-progress-determinate'}>
    <View style={s.steps}>
      {steps.map(step => <View key={step.key} style={s.step}>
        <View style={s.node}>
          {step.state === 'done' ? <View style={s.done}><Icon name="check" color="#FFFFFF" size={11} weight="regular" /></View> : null}
          {step.state === 'active' ? <Animated.View style={[s.active, { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]} /> : null}
          {step.state === 'pending' ? <View style={s.pending} /> : null}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text accessibilityLiveRegion="polite" style={[s.label, step.state === 'pending' && s.dim]}>{step.label}</Text>
          {step.note ? <Text style={s.note}>{step.note}</Text> : null}
        </View>
      </View>)}
    </View>
    {progress !== null ? <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(fill * 100) }} style={s.track}>
      <View style={[s.fill, { width: `${100 * fill}%` }]} />
    </View> : null}
    {leftNote || rightNote ? <View style={s.foot}><Text style={s.footText}>{leftNote ?? ''}</Text><Text style={s.footText}>{rightNote ?? ''}</Text></View> : null}
  </View>;
}

const s = StyleSheet.create({
  steps: { gap: 1 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  node: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  done: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  active: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.6, borderColor: '#CFE0F7', borderTopColor: colors.blue },
  pending: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#D5DEE9' },
  label: { fontSize: 13.5, lineHeight: 20, color: colors.text, fontWeight: '600' },
  dim: { color: colors.muted, fontWeight: '500' },
  note: { fontSize: 14, lineHeight: 22, color: colors.muted, fontWeight: '400' },
  track: { height: 3, borderRadius: 2, backgroundColor: '#F0F5FA', marginTop: 14, overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2, backgroundColor: colors.blue, overflow: 'hidden' },
  foot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 9 },
  footText: { fontSize: 11.5, lineHeight: 16, color: colors.muted },
});
