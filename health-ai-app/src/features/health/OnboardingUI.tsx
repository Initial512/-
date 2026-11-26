import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { colors, shadow } from '../../ui/qingshi/index.tsx';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
export function OnboardingPressable({ children, style, onPress, disabled, busy = false, ...props }: Omit<PressableProps, 'style' | 'children'> & { children: ReactNode; style?: StyleProp<ViewStyle>; busy?: boolean }) {
  const { reduceMotion } = useMoonlight();
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => { if (reduceMotion) scale.setValue(1); return () => scale.stopAnimation(); }, [reduceMotion, scale]);
  const press = (toValue: number) => {
    scale.stopAnimation();
    if (reduceMotion) { scale.setValue(1); return; }
    Animated.spring(scale, { toValue, speed: 28, bounciness: 4, useNativeDriver: true }).start();
  };
  return <AnimatedPressable {...props} disabled={disabled} accessibilityState={{ ...props.accessibilityState, disabled: !!disabled }}
    onPressIn={() => press(0.97)} onPressOut={() => press(1)} onPress={event => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      onPress?.(event);
    }} style={[style, { opacity: disabled && !busy ? 0.5 : 1, transform: [{ scale }] }]}>{children}</AnimatedPressable>;
}
export function OnboardingButton({ label, onPress, disabled = false, primary = false, busy = false }: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; busy?: boolean }) {
  return <OnboardingPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled || busy} busy={busy} onPress={onPress}
    style={[ui.button, { backgroundColor: primary ? colors.text : '#FFFFFF', borderColor: primary ? 'transparent' : colors.control }]}>
    <View style={{flexDirection:'row',alignItems:'center',gap:8,maxWidth:'100%'}}>{busy?<ActivityIndicator size={16} color={primary?'#FFFFFF':colors.text}/>:null}<Text style={{ color: primary ? '#FFFFFF' : colors.text, fontSize: 16, lineHeight: 24, fontWeight: '700', textAlign: 'center', flexShrink: 1 }}>{busy ? '保存中…' : label}</Text></View>
  </OnboardingPressable>;
}
export function OnboardingScaffold({ title, onBack, backLabel, footer, children, step, progress, scrollFooter = false }: {
  title: string; onBack?: () => void; backLabel?: string; footer?: ReactNode; children: ReactNode; step?: number; progress?: ReactNode;
  scrollFooter?: boolean;
}) {
  const inset = useSafeAreaInsets();
  const { numberFontLoaded } = useMoonlight();
  const bottomPadding = Math.max(inset.bottom, 12);
  const footerInScroll = scrollFooter && !!footer;
  return <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: inset.top }}>
    <BackgroundWash />
    <View style={ui.top}>
      {onBack ? <OnboardingPressable accessibilityRole="button" accessibilityLabel={backLabel ?? '返回上一页'} onPress={onBack} style={ui.back}>
        <Icon name="back" size={22} color={colors.text} />
      </OnboardingPressable> : <View style={{ width: 44 }} />}
      {step !== undefined ? <Text accessibilityLabel={`第 ${step + 1} 步，共 5 步`} style={{ color: colors.muted, fontSize: 14, fontVariant: ['tabular-nums'], fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined }}><Text style={{ color: colors.text }}>{step + 1}</Text> / 5</Text> : null}
    </View>
    <ScrollView key={step ?? title} testID="onboarding-scroll-content" style={ui.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={[ui.content, footerInScroll ? ui.contentWithFooter : !footer && { paddingBottom: bottomPadding }]}>
      <View>
        {progress}
        <Text accessibilityRole="header" style={ui.title}>{title}</Text>
      </View>
      {children}
      {footerInScroll ? <View testID="onboarding-scroll-footer" style={{ paddingBottom: bottomPadding }}>{footer}</View> : null}
    </ScrollView>
    {!footerInScroll && footer ? <View testID="onboarding-fixed-footer" style={[ui.footer, { paddingBottom: bottomPadding }]}><View style={ui.footerInner}>{footer}</View></View> : null}
  </View>;
}
export const ACTION_MIN_HEIGHT = 54;
export const ACTION_INSET = 13; // 12dp padding and 1dp border on each side.
export const ui = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', padding: 22, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(23,36,59,0.06)', boxShadow: shadow, gap: 16 },
  button: { minHeight: ACTION_MIN_HEIGHT, borderWidth: 1, borderRadius: 28, paddingVertical: ACTION_INSET - 1, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  top: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, minHeight: 48 },
  // 返回钮与全站圆形图标钮同一种：白底 + 控件描边。
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderRadius: 22, borderWidth: 1, borderColor: colors.border },
  scroll: { flex: 1, minHeight: 0 },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 10, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  contentWithFooter: { flexGrow: 1, paddingBottom: 0 },
  title: { fontSize: 30, lineHeight: 38, fontWeight: '700', color: colors.text, letterSpacing: -0.4 },
  footer: { flexShrink: 0, paddingTop: 6, paddingHorizontal: 20, backgroundColor: colors.background },
  footerInner: { width: '100%', maxWidth: 512, alignSelf: 'center' },
});
