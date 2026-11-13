import { useEffect, useMemo, useRef, useState, type ReactNode, type ComponentRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SurfaceIconButton } from './Surface.tsx';
import { useMoonlight } from './theme.tsx';

/** 往下拖过这么远（或甩得够快）就关闭；不够就弹回去。 */
export const SHEET_DISMISS_DISTANCE = 96;
export const SHEET_DISMISS_VELOCITY = 0.9;
export const shouldDismissSheet = (dy: number, vy: number) => dy > SHEET_DISMISS_DISTANCE || (dy > 24 && vy > SHEET_DISMISS_VELOCITY);

/**
 * White Qingshi bottom sheet; only its backdrop is translucent.
 * 只有顶部把手和标题这一条能拖：往下拖跟手，背景跟着变淡，松手按距离决定关闭或弹回。
 * 不接管内容区滚动。关闭按钮和点背景照常可用。
 */
export function Sheet({ visible, title, onClose, children, closeDisabled = false, restoreFocusOnClose = true, opaque = false, radius = 28, keyboardAware = false, stickToEnd = false, lead, subtitle, footer }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; closeDisabled?: boolean; restoreFocusOnClose?: boolean; opaque?: boolean; radius?: number; keyboardAware?: boolean; /** 内容变长时自动滚到底（对话）。 */ stickToEnd?: boolean; /** 标题左侧的标识（如图标圆章）。 */ lead?: ReactNode; /** 标题下方的一行说明。 */ subtitle?: string; footer?: ReactNode }) {
  const { colors, reduceMotion, restoreFocus } = useMoonlight();
  const inset = useSafeAreaInsets();
  const heading = useRef<ComponentRef<typeof Text> | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView> | null>(null);
  useEffect(() => {
    if (!visible || !keyboardAware) return;
    const shown = Keyboard.addListener('keyboardDidShow', () => scroll.current?.scrollToEnd({ animated: false }));
    return () => shown.remove();
  }, [visible, keyboardAware]);
  const scrollHeight = useRef(0);
  const wasVisible = useRef(false);
  const [drag] = useState(() => new Animated.Value(0));
  useEffect(() => { if (visible) drag.setValue(0); }, [visible, drag]);
  useEffect(() => {
    const closing = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (!closing || !restoreFocusOnClose) return;
    const timer = setTimeout(restoreFocus, reduceMotion ? 0 : 220);
    return () => clearTimeout(timer);
  }, [visible, reduceMotion, restoreFocus, restoreFocusOnClose]);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => !closeDisabled && g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (shouldDismissSheet(g.dy, g.vy)) {
        if (reduceMotion) { onClose(); return; }
        Animated.timing(drag, { toValue: 600, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => onClose());
        return;
      }
      if (reduceMotion) { drag.setValue(0); return; }
      Animated.spring(drag, { toValue: 0, speed: 20, bounciness: 4, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => drag.setValue(0),
  }), [drag, onClose, closeDisabled, reduceMotion]);
  const backdrop = drag.interpolate({ inputRange: [0, 320], outputRange: [1, 0], extrapolate: 'clamp' });
  const Overlay = keyboardAware ? KeyboardAvoidingView : View;
  return <Modal transparent visible={visible} statusBarTranslucent animationType={reduceMotion ? 'none' : 'fade'}
    onRequestClose={() => { if (!closeDisabled) onClose(); }} onShow={() => { if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus'); }}>
    <Overlay testID={keyboardAware ? 'keyboard-aware-sheet' : undefined} style={s.overlay} {...(keyboardAware ? { behavior: Platform.OS === 'ios' ? 'padding' as const : 'height' as const } : {})}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.backdrop, { opacity: backdrop }]} />
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} disabled={closeDisabled} accessibilityState={{ disabled: closeDisabled }} accessibilityRole="button" accessibilityLabel={`关闭${title}`} />
      {/* 与 Surface 同样的实底白卡；这里直接用 Animated.View，才能跟手位移。 */}
      <Animated.View style={[s.panel, { borderTopLeftRadius: radius, borderTopRightRadius: radius }, opaque && {backgroundColor:'#FFFFFF'}, { marginTop: inset.top + 20, paddingBottom: Math.max(inset.bottom, 16), transform: [{ translateY: drag }] }]}>
          <View testID="sheet-drag-handle" {...pan.panHandlers}>
            <View style={s.handle} /><View style={s.header}>{lead}<View style={s.titleBlock}><Text ref={heading} accessible accessibilityRole="header" style={[s.title, { color: colors.ink }]}>{title}</Text>
              {subtitle ? <Text style={[s.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}</View>
              <SurfaceIconButton compact icon="close" label={`关闭${title}`} disabled={closeDisabled} onPress={onClose} />
            </View>
          </View>
          <ScrollView ref={scroll} testID="sheet-scroll-content" showsVerticalScrollIndicator={false} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}
            onContentSizeChange={stickToEnd ? () => scroll.current?.scrollToEnd({ animated: false }) : undefined}
            onLayout={keyboardAware ? event => {
              const height = event.nativeEvent.layout.height;
              if (height < scrollHeight.current) scroll.current?.scrollToEnd({ animated: false });
              scrollHeight.current = height;
            } : undefined}>{children}</ScrollView>
          {footer ? <View style={s.footer}>{footer}</View> : null}
      </Animated.View>
    </Overlay>
  </Modal>;
}
const s = StyleSheet.create({
  footer: { paddingTop: 8, flexShrink: 0 },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(23,36,59,0.45)' },
  // 把手 40×4：比旧的 36 更容易看到，颜色比控件描边深一级。
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D5DDE7', alignSelf: 'center', marginTop: 8 },
  // 只圆上两角：面板贴着屏幕底边，下两角圆了像一张没放稳的卡。
  panel: { maxHeight: '88%', paddingHorizontal: 20, backgroundColor: '#FFFFFF' }, header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingBottom: 16 },
  titleBlock: { flex: 1, gap: 2 }, subtitle: { fontSize: 13, lineHeight: 18 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3 }, content: { paddingBottom: 24, gap: 20 },
});
