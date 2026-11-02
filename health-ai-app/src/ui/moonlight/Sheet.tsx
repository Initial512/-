import { useEffect, useRef, type ReactNode, type ComponentRef } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassIconButton, GlassSurface } from './Glass.tsx';
import { useMoonlight } from './theme.tsx';

/** Native Modal uses a frost surface: it never samples across native windows. */
export function Sheet({ visible, title, onClose, children, closeDisabled = false, restoreFocusOnClose = true, opaque = false }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; closeDisabled?: boolean; restoreFocusOnClose?: boolean; opaque?: boolean }) {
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
      <GlassSurface live={false} radius={30} style={[s.panel, opaque && {backgroundColor:'#FFFFFF'}, { marginTop: inset.top + 20, paddingBottom: Math.max(inset.bottom, 16) }]}>
        <View style={s.header}><Text ref={heading} accessible accessibilityRole="header" style={[s.title, { color: colors.ink }]}>{title}</Text>
          <GlassIconButton icon="close" label={`关闭${title}`} disabled={closeDisabled} onPress={onClose} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>{children}</ScrollView>
      </GlassSurface>
    </View>
  </Modal>;
}
const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(12,18,36,0.32)', justifyContent: 'flex-end', paddingHorizontal: 8 },
  panel: { maxHeight: '88%', paddingHorizontal: 20 }, header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  title: { fontSize: 24, lineHeight: 32, flex: 1 }, content: { paddingBottom: 24, gap: 20 },
});
