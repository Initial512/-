import { useRef, useState, type ReactNode, type RefObject, type ComponentRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { BackgroundWash } from '../qingshi/Texture.tsx';
import { colors as qingshi } from '../qingshi/index.tsx';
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

/** Solid Qingshi surface; no transparency or native blur target. */
export function Surface({ children, style, radius = 24 }: { children?: ReactNode; style?: StyleProp<ViewStyle>; radius?: number }) {
  return <View style={[{backgroundColor: '#FFFFFF', borderRadius: radius}, style]}>{children}</View>;
}

/**
 * 圆形图标按钮：白底 + 1px 控件描边（与次按钮、小胶囊同一种控件语言；阴影只留给卡片和浮层）。
 * 默认 48（可见 44），compact 44（可见 40，外扩 4 的触控区），large 80。外圈 2px 只用来画焦点环。
 */
export function SurfaceIconButton({ icon, label, hint, onPress, disabled = false, large = false, compact = false, expanded, testID, opensOverlay = false, buttonRef }: {
  icon: IconName; label: string; hint?: string; onPress: () => void; disabled?: boolean; large?: boolean; compact?: boolean; expanded?: boolean; testID?: string; opensOverlay?: boolean;
  buttonRef?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const { colors, rememberFocus } = useMoonlight();
  const button = useRef<ComponentRef<typeof View> | null>(null);
  const [focused, setFocused] = useState(false);
  const [tooltip, setTooltip] = useState(false);
  const size = compact ? 44 : large ? 80 : 48;
  const inner = size - 4;
  return <View style={{ alignItems: 'center' }}>
    <Pressable ref={buttonRef ?? button} testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={() => { if (opensOverlay) rememberFocus(buttonRef ?? button); onPress(); }}
      onLongPress={() => setTooltip(true)} onPressOut={() => setTooltip(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} hitSlop={compact ? 4 : 0}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, borderWidth: 2,
        borderColor: focused ? colors.focus : 'transparent', transform: [{ scale: pressed ? 0.96 : 1 }] }]}>
      {({ pressed }) => <Surface radius={inner / 2} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface,
        borderWidth: 1, borderColor: qingshi.control }}>
        {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.pressed, borderRadius: inner / 2 }]} /> : null}
        <View style={{ zIndex: 1 }}><Icon name={icon} size={large ? 32 : compact ? 20 : 22} color={disabled ? qingshi.disabled : colors.ink} /></View>
      </Surface>}
    </Pressable>
    {tooltip ? <View pointerEvents="none" style={[styles.tooltip, { backgroundColor: colors.surface }]}><Text style={{ color: colors.ink, fontSize: 14 }}>{label}</Text></View> : null}
  </View>;
}
const styles = StyleSheet.create({
  scene: { flex: 1 }, tooltip: { position: 'absolute', bottom: '100%', padding: 8, borderRadius: 8, minWidth: 100, alignItems: 'center', zIndex: 10 },
});
