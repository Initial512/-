import { useRef, useState, type ReactNode, type RefObject, type ComponentRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { BackgroundWash } from '../oura/Texture.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { useMoonlight } from './theme.tsx';

export function MoonlightScene({ children, photoUri, onPhotoUnavailable }: { children: ReactNode; photoUri?: string | null; onPhotoUnavailable?: () => void }) {
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  const { colors } = useMoonlight();
  return <View style={[styles.scene, { backgroundColor: colors.background }]}>
    <BackgroundWash />
    {photoUri && brokenPhoto !== photoUri ? <Image source={{uri: photoUri}} onError={() => {setBrokenPhoto(photoUri); onPhotoUnavailable?.();}} style={StyleSheet.absoluteFill} accessibilityLabel="本机餐食照片" /> : null}
    {children}
  </View>;
}

/** Solid Orea surface; no transparency or native blur target. */
export function Surface({ children, style, radius = 24 }: { children?: ReactNode; style?: StyleProp<ViewStyle>; radius?: number }) {
  return <View style={[{backgroundColor: '#FFFFFF', borderRadius: radius}, style]}>{children}</View>;
}

export function SurfaceIconButton({ icon, label, hint, onPress, disabled = false, large = false, compact = false, expanded, testID, opensOverlay = false, buttonRef }: {
  icon: IconName; label: string; hint?: string; onPress: () => void; disabled?: boolean; large?: boolean; compact?: boolean; expanded?: boolean; testID?: string; opensOverlay?: boolean;
  buttonRef?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const { colors, rememberFocus } = useMoonlight();
  const button = useRef<ComponentRef<typeof View> | null>(null);
  const [focused, setFocused] = useState(false);
  const [tooltip, setTooltip] = useState(false);
  const size = compact ? 36 : large ? 80 : 52;
  return <View style={{ alignItems: 'center' }}>
    <Pressable ref={buttonRef ?? button} testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={() => { if (opensOverlay) rememberFocus(buttonRef ?? button); onPress(); }}
      onLongPress={() => setTooltip(true)} onPressOut={() => setTooltip(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, borderWidth: 2,
        borderColor: focused ? colors.focus : 'transparent', transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
      {({ pressed }) => <Surface radius={size / 2} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: compact ? colors.tint : colors.surface, borderColor: focused ? colors.focus : colors.edge }}>
        {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.pressed }]} /> : null}
        <View style={{ zIndex: 1 }}><Icon name={icon} size={large ? 32 : 24} color={disabled ? colors.muted : colors.ink} /></View>
      </Surface>}
    </Pressable>
    {tooltip ? <View pointerEvents="none" style={[styles.tooltip, { backgroundColor: colors.surface }]}><Text style={{ color: colors.ink, fontSize: 14 }}>{label}</Text></View> : null}
  </View>;
}
const styles = StyleSheet.create({
  scene: { flex: 1 }, tooltip: { position: 'absolute', bottom: '100%', padding: 8, borderRadius: 8, minWidth: 100, alignItems: 'center', zIndex: 10 },
});
