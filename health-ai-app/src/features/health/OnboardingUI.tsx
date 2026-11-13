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
    style={[ui.button, { backgroundColor: primary ? colors.text : '#FFFFFF', borderColor: primary ? 'transparent' : colors.border }]}>
    <View style={{flexDirection:'row',alignItems:'center',gap:8,maxWidth:'100%'}}>{busy?<ActivityIndicator size={16} color={primary?'#FFFFFF':colors.text}/>:null}<Text style={{ color: primary ? '#FFFFFF' : colors.text, fontSize: 16, lineHeight: 24, fontWeight: '700', textAlign: 'center', flexShrink: 1 }}>{busy ? '保存中…' : label}</Text></View>
  </OnboardingPressable>;
}
export function OnboardingScaffold({ title, onBack, backLabel, footer, children, step, progress, scrollFooter = false }: {
  title: string; onBack?: () => void; backLabel?: string; footer?: ReactNode; children: ReactNode; step?: number; progress?: ReactNode;
  scrollFooter?: boolean;
}) {
  const inset = useSafeAreaInsets();
  const { numberFontLoaded } = useMoonlight();
  return <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: inset.top }}>
    <BackgroundWash />
    <View style={ui.top}>
      {onBack ? <OnboardingPressable accessibilityRole="button" accessibilityLabel={backLabel ?? '返回上一页'} onPress={onBack} style={ui.back}>
        <Icon name="back" size={22} color={colors.text} />
      </OnboardingPressable> : <View style={{ width: 44 }} />}
      {step !== undefined ? <Text accessibilityLabel={`第 ${step + 1} 步，共 5 步`} style={{ color: colors.muted, fontSize: 14, fontVariant: ['tabular-nums'], fontFamily: numberFontLoaded ? 'Nunito_800ExtraBold' : undefined }}><Text style={{ color: colors.text }}>{step + 1}</Text> / 5</Text> : null}
    </View>
    <ScrollView key={step} testID={scrollFooter ? 'onboarding-scroll-content' : undefined} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={[ui.content, scrollFooter && { flexGrow: 1 }]}>
      {progress}
      <Text accessibilityRole="header" style={ui.title}>{title}</Text>
      {children}
      {scrollFooter && footer ? <View testID="onboarding-scroll-footer" style={{ paddingBottom: Math.max(inset.bottom, 16) }}>{footer}</View> : null}
    </ScrollView>
    {!scrollFooter && footer ? <View style={[ui.footer, { paddingBottom: Math.max(inset.bottom, 16) }]}><View style={ui.footerInner}>{footer}</View></View> : null}
  </View>;
}
export const ui = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', padding: 20, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(23,36,59,0.05)', boxShadow: shadow, gap: 14 },
  button: { minHeight: 56, borderWidth: 1, borderRadius: 28, paddingVertical: 16, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  top: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 64 },
  // 返回钮与全站圆形图标钮同一种：白底 + 控件描边。
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderRadius: 22, borderWidth: 1, borderColor: colors.control },
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, gap: 20, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { fontSize: 30, lineHeight: 42, fontWeight: '700', color: colors.text, letterSpacing: -0.6 },
  footer: { paddingTop: 12, paddingHorizontal: 24, backgroundColor: '#F6F9FC' },
  footerInner: { width: '100%', maxWidth: 512, alignSelf: 'center' },
});
