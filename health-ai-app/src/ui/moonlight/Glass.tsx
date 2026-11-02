import { createContext, useContext, useRef, useState, type ReactNode, type RefObject, type ComponentRef } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackgroundWash } from '../oura/Texture.tsx';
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
      {!showPhoto ? <BackgroundWash /> : null}
      {showPhoto ? <Image key={photoUri} source={{ uri: photoUri }} onError={() => { setBrokenPhoto(photoUri); onPhotoUnavailable?.(); }} style={styles.foodBackground} resizeMode="cover" accessibilityLabel="本机餐食照片" /> : null}
      {showPhoto ? <View pointerEvents="none" style={[styles.photoScrim, { backgroundColor: dark ? 'rgba(24,27,36,0.28)' : 'rgba(244,246,252,0.15)' }]} /> : null}
      {showPhoto ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: inset.top, backgroundColor: colors.surface }} /> : null}
    </BlurTargetView>
    {children}
  </View></Target.Provider>;
}

export function GlassSurface({ children, style, live = true, radius = 24, blurTarget }: {
  children?: ReactNode; style?: StyleProp<ViewStyle>; live?: boolean; radius?: number; blurTarget?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const { colors, canBlur } = useMoonlight();
  const sceneTarget = useContext(Target);
  const target = blurTarget ?? sceneTarget;
  const blur = live && canBlur && (Platform.OS !== 'android' || !!target);
  const layout = StyleSheet.flatten(style) ?? {};
  return <View style={[styles.glass, { borderRadius: radius, borderColor: colors.edge, backgroundColor: canBlur ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.96)' }, style]}>
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 0, borderRadius: radius, overflow: 'hidden' }]}>
      {blur ? <BlurView tint="light" intensity={45} blurMethod={Platform.OS === 'android' ? 'dimezisBlurViewSdk31Plus' : undefined} blurTarget={Platform.OS === 'android' ? target : undefined} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} /> : null}
    </View>
    {/* An explicit foreground layer keeps SVG icons above the frost on native and Web. */}
    <View style={{ zIndex: 1, flexGrow: 1, flexShrink: 1, alignSelf: 'stretch', flexDirection: layout.flexDirection, alignItems: layout.alignItems, justifyContent: layout.justifyContent, gap: layout.gap, rowGap: layout.rowGap, columnGap: layout.columnGap }}>{children}</View>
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
  const size = large ? 80 : 52;
  return <View style={{ alignItems: 'center' }}>
    <Pressable ref={buttonRef ?? button} testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={() => { if (opensOverlay) rememberFocus(buttonRef ?? button); onPress(); }}
      onLongPress={() => setTooltip(true)} onPressOut={() => setTooltip(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, borderWidth: 2,
        borderColor: focused ? colors.focus : 'transparent', transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
      {({ pressed }) => <GlassSurface live={false} radius={size / 2} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderColor: focused ? colors.focus : colors.edge }}>
        {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.pressed }]} /> : null}
        <View style={{ zIndex: 1 }}><Icon name={icon} size={large ? 32 : 24} color={disabled ? colors.muted : colors.ink} /></View>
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
