import { useEffect, useRef, type ReactNode, type ComponentRef } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SurfaceIconButton, Surface } from './Surface.tsx';
import { useMoonlight } from './theme.tsx';

/** White Orea bottom sheet; only its backdrop is translucent. */
export function Sheet({ visible, title, onClose, children, closeDisabled = false, restoreFocusOnClose = true, opaque = false, radius = 28 }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; closeDisabled?: boolean; restoreFocusOnClose?: boolean; opaque?: boolean; radius?: number }) {
  const { colors, reduceMotion, restoreFocus } = useMoonlight();
  const inset = useSafeAreaInsets();
  const heading = useRef<ComponentRef<typeof Text> | null>(null);
  const wasVisible = useRef(false);
  useEffect(() => {
    const closing = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (!closing || !restoreFocusOnClose) return;
    const timer = setTimeout(restoreFocus, reduceMotion ? 0 : 220);
    return () => clearTimeout(timer);
  }, [visible, reduceMotion, restoreFocus, restoreFocusOnClose]);
  return <Modal transparent visible={visible} statusBarTranslucent animationType={reduceMotion ? 'none' : 'fade'}
    onRequestClose={() => { if (!closeDisabled) onClose(); }} onShow={() => { if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus'); }}>
    <View style={s.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} disabled={closeDisabled} accessibilityState={{ disabled: closeDisabled }} accessibilityRole="button" accessibilityLabel={`关闭${title}`} />
      <Surface radius={radius} style={[s.panel, opaque && {backgroundColor:'#FFFFFF'}, { marginTop: inset.top + 20, paddingBottom: Math.max(inset.bottom, 16) }]}>
        <View style={s.handle} /><View style={s.header}><Text ref={heading} accessible accessibilityRole="header" style={[s.title, { color: colors.ink }]}>{title}</Text>
          <SurfaceIconButton icon="close" label={`关闭${title}`} disabled={closeDisabled} onPress={onClose} />
        </View>
        <ScrollView testID="sheet-scroll-content" showsVerticalScrollIndicator={false} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>{children}</ScrollView>
      </Surface>
    </View>
  </Modal>;
}
const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(23,36,59,0.45)', justifyContent: 'flex-end' },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#DCE2EA', alignSelf: 'center', marginTop: 10 },
  panel: { maxHeight: '88%', paddingHorizontal: 20 }, header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  title: { fontSize: 24, lineHeight: 32, flex: 1 }, content: { paddingBottom: 24, gap: 20 },
});
