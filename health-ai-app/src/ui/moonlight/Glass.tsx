import { BlurTargetView, BlurView } from 'expo-blur';
import { createContext, useContext, useRef, useState, type ReactNode, type RefObject, type ComponentRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon.tsx';
import { useMoonlight } from './theme.tsx';

const Target = createContext<RefObject<ComponentRef<typeof View> | null> | undefined>(undefined);
export function MoonlightScene({ children, photoUri, onPhotoUnavailable }: { children: ReactNode; photoUri?: string | null; onPhotoUnavailable?: () => void }) {
  const target = useRef<ComponentRef<typeof View> | null>(null);
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  const { colors, dark } = useMoonlight();
  const inset = useSafeAreaInsets();
  const showPhoto = photoUri && brokenPhoto !== photoUri;
  return <Target.Provider value={target}><View style={[styles.scene, { backgroundColor: colors.background }]}>
    <BlurTargetView ref={target} style={StyleSheet.absoluteFill}>
      <Image source={require('../../../assets/moonlight-background.png')} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', opacity: dark ? 0.09 : 1 }]} resizeMode="cover" accessible={false} />
      {showPhoto ? <Image key={photoUri} source={{ uri: photoUri }} onError={() => { setBrokenPhoto(photoUri); onPhotoUnavailable?.(); }} style={styles.foodBackground} resizeMode="cover" accessibilityLabel="本机餐食照片" /> : null}
      {showPhoto ? <View pointerEvents="none" style={[styles.photoScrim, { backgroundColor: dark ? 'rgba(24,27,36,0.28)' : 'rgba(244,246,252,0.15)' }]} /> : null}
      {showPhoto ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: inset.top, backgroundColor: colors.surface }} /> : null}
    </BlurTargetView>
    {children}
  </View></Target.Provider>;
}

export function GlassSurface({ children, style, live = true, radius = 28 }: { children?: ReactNode; style?: StyleProp<ViewStyle>; live?: boolean; radius?: number }) {
  const target = useContext(Target);
  const { canBlur, colors, dark } = useMoonlight();
  const blur = live && canBlur && !!target;
  return <View style={[styles.glass, { borderRadius: radius, borderColor: colors.edge }, style]}>
    {blur ? <BlurView pointerEvents="none" blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" tint={dark ? 'dark' : 'light'} intensity={36} blurReductionFactor={4} style={StyleSheet.absoluteFill} /> : null}
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: blur || (canBlur && !live) ? colors.tint : colors.surface, opacity: blur || (canBlur && !live) ? 1 : 0.96 }]} />
    {children}
  </View>;
}

export function GlassIconButton({ icon, label, hint, onPress, disabled = false, large = false, expanded, testID, opensOverlay = false, buttonRef }: {
  icon: IconName; label: string; hint?: string; onPress: () => void; disabled?: boolean; large?: boolean; expanded?: boolean; testID?: string; opensOverlay?: boolean;
  buttonRef?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const { colors, rememberFocus } = useMoonlight();
  const button = useRef<ComponentRef<typeof View> | null>(null);
  const [focused, setFocused] = useState(false);
  const [tooltip, setTooltip] = useState(false);
  const size = large ? 80 : 56;
  return <View style={{ alignItems: 'center' }}>
    <Pressable ref={buttonRef ?? button} testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={() => { if (opensOverlay) rememberFocus(buttonRef ?? button); onPress(); }}
      onLongPress={() => setTooltip(true)} onPressOut={() => setTooltip(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, borderWidth: 2,
        borderColor: focused ? colors.focus : 'transparent', transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
      {({ pressed }) => <GlassSurface live={false} radius={size / 2} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderColor: focused ? colors.focus : colors.edge }}>
        {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.pressed }]} /> : null}
        <Icon name={icon} size={large ? 32 : 24} color={disabled ? colors.muted : colors.ink} />
      </GlassSurface>}
    </Pressable>
    {tooltip ? <View pointerEvents="none" style={[styles.tooltip, { backgroundColor: colors.surface }]}><Text style={{ color: colors.ink, fontSize: 14 }}>{label}</Text></View> : null}
  </View>;
}
const styles = StyleSheet.create({
  scene: { flex: 1 }, glass: { borderWidth: 1, overflow: 'hidden' },
  foodBackground: { position: 'absolute', top: 0, left: 0, right: 0, width: '100%', height: '76%' },
  photoScrim: { ...StyleSheet.absoluteFill }, tooltip: { position: 'absolute', bottom: '100%', padding: 8, borderRadius: 8, minWidth: 100, alignItems: 'center', zIndex: 10 },
});
