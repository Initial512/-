import * as Haptics from 'expo-haptics';
import { memo, useEffect, useId, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Svg, { Defs, LinearGradient, Line, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { parseHeightInput, parseWeightInput } from '../../domain/health/profileDetails.ts';
import { parseHealthNumber } from '../../domain/health/nutritionPlan.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { colors } from '../../ui/qingshi/index.tsx';
import { ui } from './OnboardingUI.tsx';
import { clampRulerValue, formatBodyMeasurement, formatRulerLabel, isRulerLabelVisible, RULER_SPACING, rulerOffsetToValue, rulerValueToOffset } from './rulerMath.ts';

type RulerLabel = { value: number; text: string; x: number };
const RULER_HAPTIC_INTERVAL_MS = 60;
/** 刻度线/标签层只依赖窗口与布局；memo 后数值变化不会重建数十条 SVG 元素。 */
const RulerSvg = memo(function RulerSvg({ labels, visibleCount, groupWidth, windowStart, min, step, group, tickCount, width, scrollOffset, labelWidths }: {
  labels: RulerLabel[]; visibleCount: number; groupWidth: number; windowStart: number; min: number; step: number; group: number;
  tickCount: number; width: number; scrollOffset: number; labelWidths: Record<string, number>;
}) {
  return <Svg width={(visibleCount + 1) * groupWidth + 64} height={62} style={{position:'absolute',left:windowStart*groupWidth - 32}} accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
    {Array.from({ length: tickCount + 1 }, (_, i) => <Line key={i} x1={32 + i * RULER_SPACING} x2={32 + i * RULER_SPACING} y1={(min + windowStart * group + i * step) % group === 0 ? 6 : i % 5 === 0 ? 14 : 21} y2={30} stroke={(min + windowStart * group + i * step) % group === 0 ? '#9DADBF' : '#CEDAE7'} strokeWidth={(min + windowStart * group + i * step) % group === 0 ? 1.5 : 1} />)}
    {labels.map(({ text, x }) => isRulerLabelVisible(width / 2 + windowStart * groupWidth + x - scrollOffset, labelWidths[text] ?? 0, width)
      ? <SvgText key={text} x={32 + x} y={54} textAnchor="middle" fill="#697588" fontFamily="Nunito_600SemiBold" fontWeight="600" fontSize={13}>{text}</SvgText> : null)}
  </Svg>;
});

/** Height and age use whole steps; weight uses 0.5 kg steps. */
export function BodyRuler({ label, unit, min, max, value, onChange, step = 0.5, disabled = false, defaultValue = min === 100 ? 170 : 70, integerOnly = false, compact = false }: {
  label: string; unit: string; min: number; max: number; value: string; onChange: (text: string) => void; step?: 1 | 0.5;
  disabled?: boolean; defaultValue?: number; integerOnly?: boolean; compact?: boolean;
}) {
  const { colors: theme, numberFontLoaded } = useMoonlight();
  const fadeId = useId().replace(/:/g, '');
  const [scrollOffset, setScrollOffset] = useState(0);
  const [labelWidths, setLabelWidths] = useState<Record<string, number>>({});
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [editing, setEditing] = useState(false);
  const edited = useRef(false);
  const [measurementDraft, setMeasurementDraft] = useState('');
  const [numberWidth, setNumberWidth] = useState(100);
  const group = 5;
  const subdivisions = group / step;
  const groupWidth = subdivisions * RULER_SPACING;
  const [width, setWidth] = useState(280);
  const parsed = parseHealthNumber(value);
  const current = parsed !== null && Number.isFinite(parsed) ? clampRulerValue(Math.round(parsed / step) * step, min, max) : defaultValue;
  const displayValue = editing ? measurementDraft : value && parsed !== null && Number.isFinite(parsed) && parsed >= min && parsed <= max && (!integerOnly || Number.isInteger(parsed)) ? current.toFixed(step === 1 ? 0 : 1) : value;
  const interacting = useRef(false);
  const hapticScroll = useRef<{ tick: number; active: boolean } | null>(null);
  const lastHapticAt = useRef(-Infinity);
  const [windowStart, setWindowStart] = useState(0);
  const windowStartRef = useRef(0);
  const emitted = useRef<string | null>(null);
  const ready = useRef(false);
  const previousWidth = useRef(width);
  useEffect(() => {
    if (emitted.current === value && previousWidth.current === width) { emitted.current = null; return; }
    previousWidth.current = width;
    ready.current = false;
    hapticScroll.current = null;
    const offset = rulerValueToOffset(current, min, max, step);
    interacting.current = false;
    const nextWindowStart = Math.max(0, Math.floor(offset / groupWidth) - 2);
    if (nextWindowStart !== windowStartRef.current) {
      windowStartRef.current = nextWindowStart;
      setWindowStart(nextWindowStart);
    }
    setScrollOffset(offset);
    const frame = requestAnimationFrame(() => { scroll.current?.scrollTo({ x: offset, animated: false }); ready.current = true; });
    return () => cancelAnimationFrame(frame);
  }, [current, min, max, width, value, step, groupWidth]);
  const change = (next: number) => { const text = String(next); emitted.current = text; onChange(text); };
  // Each minor tick is exactly one step; height labels appear every 5 cm.
  const count = Math.ceil((max - min) / group);
  const visibleCount = Math.min(count - windowStart, Math.ceil(width / groupWidth) + 5);
  const labelStart = Math.ceil((min + windowStart * group) / group) * group;
  const labels = useMemo(() => Array.from({ length: visibleCount + 1 }, (_, i) => ({
    value: labelStart + i * group,
    text: formatRulerLabel(labelStart + i * group),
    x: (labelStart - min - windowStart * group + i * group) / step * RULER_SPACING,
  })).filter(label => label.value <= max), [visibleCount, labelStart, min, max, step, group, windowStart]);
  const tickCount = useMemo(
    () => Math.min(visibleCount * subdivisions, Math.floor((max - min - windowStart * group) / step)),
    [visibleCount, subdivisions, max, min, windowStart, step, group],
  );
  const gesture = () => { if (disabled) return; interacting.current = true; if (!value.trim()) change(current); };
  const beginDrag = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    gesture();
    if (!ready.current || disabled || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
    hapticScroll.current = { tick: rulerOffsetToValue(event.nativeEvent.contentOffset.x, min, max, step), active: true };
  };
  const setHapticScrollActive = (active: boolean) => {
    if (hapticScroll.current) hapticScroll.current.active = active;
  };
  const tickFeedback = (next: number) => {
    const drag = hapticScroll.current;
    if (!drag || drag.tick === next) return;
    drag.tick = next;
    if (!drag.active || disabled) return;
    const now = performance.now();
    if (now - lastHapticAt.current < RULER_HAPTIC_INTERVAL_MS) return;
    lastHapticAt.current = now;
    // Android 的 selectionAsync 直接调用 Vibrator，原生刻度反馈会遵循系统触觉开关。
    const feedback = Platform.OS === 'android'
      ? Haptics.performAndroidHapticsAsync(Platform.Version >= 34 ? Haptics.AndroidHaptics.Segment_Frequent_Tick : Haptics.AndroidHaptics.Clock_Tick)
      : Haptics.selectionAsync();
    void feedback.catch(() => undefined);
  };
  const webWheel = Platform.OS === 'web' ? { onWheel: gesture } : {};
  return <View style={[ui.card, compact && styles.compactCard]}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>{label}</Text>
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 4 }}>
      <Text accessible={false} aria-hidden pointerEvents="none" onLayout={event=>setNumberWidth(event.nativeEvent.layout.width)} style={{position:'absolute',opacity:0,fontSize:40,fontWeight:'800',fontFamily:numberFontLoaded?'Nunito_800ExtraBold':undefined,fontVariant:['tabular-nums']}}>{displayValue || '—'}</Text>
      <TextInput editable={!disabled} accessibilityLabel={`${label}（${unit}）`} keyboardType={integerOnly ? 'number-pad' : 'decimal-pad'} maxLength={12}
        value={displayValue} onFocus={() => { edited.current = false; setMeasurementDraft(integerOnly ? value : formatBodyMeasurement(value, step === 1 ? 0 : 1)); setEditing(true); }} onBlur={() => {
          setEditing(false);
          if (edited.current) {
            const rounded = integerOnly ? parseHealthNumber(measurementDraft) : step === 1 ? parseHeightInput(measurementDraft) : parseWeightInput(measurementDraft);
            if (rounded !== null && Number.isFinite(rounded)) onChange(String(rounded));
          }
        }} onChangeText={text => { edited.current = true; setMeasurementDraft(text); emitted.current = null; onChange(text); }} placeholder="—" placeholderTextColor={theme.muted}
        style={[{ width: Math.max(44, numberWidth + 8), maxWidth: '80%', paddingHorizontal: 4, paddingVertical: 4, textAlign: 'center', color: colors.text, fontSize: 40, lineHeight: 54, fontWeight: '800', fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined, fontVariant: ['tabular-nums'] }, compact && styles.compactInput]} />
      <Text style={{ color: colors.muted, fontSize: 18, fontWeight: '700' }}>{unit}</Text>
    </View>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{ position: 'absolute', left: 0, right: 0, height: 62, opacity: 0 }}>
      {labels.map(({ text }) => <Text key={`${numberFontLoaded}-${text}`} numberOfLines={1} allowFontScaling={false}
        onLayout={event => { const measured = event.nativeEvent.layout.width; setLabelWidths(previous => previous[text] === measured ? previous : { ...previous, [text]: measured }); }}
        style={{ position: 'absolute', fontFamily: 'Nunito_600SemiBold', fontWeight: '600', fontSize: 13 }}>{text}</Text>)}
    </View>
    <View {...webWheel} onLayout={event => {
      setWidth(event.nativeEvent.layout.width);
      requestAnimationFrame(() => {
        hapticScroll.current = null;
        scroll.current?.scrollTo({ x: rulerValueToOffset(current, min, max, step), animated: false });
        ready.current = true;
      });
    }}>
      <ScrollView ref={scroll} horizontal scrollEnabled={!disabled} showsHorizontalScrollIndicator={false} snapToInterval={RULER_SPACING}
        decelerationRate="fast" scrollEventThrottle={32} onTouchStart={gesture} onScrollBeginDrag={beginDrag} onPointerDown={gesture}
        onScrollEndDrag={() => setHapticScrollActive(false)} onMomentumScrollBegin={() => setHapticScrollActive(true)}
        onMomentumScrollEnd={() => { hapticScroll.current = null; }} contentContainerStyle={{ paddingHorizontal: width / 2 }}
        accessibilityRole="adjustable" accessibilityLabel={`${label}刻度尺`} accessibilityHint="滑动调整数值，或编辑当前数字。"
        accessibilityState={{ disabled }} accessibilityValue={{ min, max, now: parsed !== null && Number.isFinite(parsed) ? current : undefined, text: value ? `${formatBodyMeasurement(value, step === 1 ? 0 : 1)} ${unit}` : '尚未填写' }}
        accessibilityActions={[{ name: 'increment', label: `增加${step}` }, { name: 'decrement', label: `减少${step}` }]}
        onAccessibilityAction={event => { if (!disabled) onChange(String(rulerOffsetToValue(rulerValueToOffset(current, min, max, step) + (event.nativeEvent.actionName === 'increment' ? RULER_SPACING : -RULER_SPACING), min, max, step))); }}
        onScroll={event => {
          const offset = event.nativeEvent.contentOffset.x;
          // 只在跨过窗口边界时 setState；滚动期间不再每个事件重渲染整把尺子。
          const nextWindowStart = Math.max(0, Math.min(count, Math.floor(offset / groupWidth) - 2));
          if (nextWindowStart !== windowStartRef.current) {
            windowStartRef.current = nextWindowStart;
            setWindowStart(nextWindowStart);
            setScrollOffset(offset);
          }
          if (!ready.current || !interacting.current) return;
          const next = rulerOffsetToValue(offset, min, max, step);
          tickFeedback(next);
          change(next);
        }}>
        <View style={{width:(max - min) / step * RULER_SPACING + 1,height:62}}>
        <RulerSvg labels={labels} visibleCount={visibleCount} groupWidth={groupWidth} windowStart={windowStart}
          min={min} step={step} group={group} tickCount={tickCount} width={width} scrollOffset={scrollOffset} labelWidths={labelWidths} />
        </View>
      </ScrollView>
      <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <Svg width={width} height={62}>
          <Defs>
            <LinearGradient id={`${fadeId}-left`} x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor="#FFFFFF" stopOpacity={1} /><Stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id={`${fadeId}-right`} x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="100%" stopColor="#FFFFFF" stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width={24} height={62} fill={`url(#${fadeId}-left)`} />
          <Rect x={width - 24} width={24} height={62} fill={`url(#${fadeId}-right)`} />
        </Svg>
      </View>
      {value.trim() ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}><View style={{ width: 3, height: 36, borderRadius: 2, backgroundColor: colors.blue }} /></View> : null}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  compactCard: { paddingHorizontal: 16, paddingVertical: 10, gap: 4 },
  compactInput: { paddingVertical: 0 },
});
