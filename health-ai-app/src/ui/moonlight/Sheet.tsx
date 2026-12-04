import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type ComponentRef } from 'react';
import { AccessibilityInfo, Dimensions, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TransitionView, useBackdropStyle, useSlideStyle, useTransitionProgress } from '../motion/transition';
import { SurfaceIconButton } from './Surface.tsx';
import { useMoonlight } from './theme.tsx';

/** 往下拖过这么远（或甩得够快）就关闭；不够就弹回去。 */
export const SHEET_DISMISS_DISTANCE = 96;
export const SHEET_DISMISS_VELOCITY = 0.9;
export const SHEET_TRANSITION_MS = 260;
export const shouldDismissSheet = (dy: number, vy: number) => dy > SHEET_DISMISS_DISTANCE || (dy > 24 && vy > SHEET_DISMISS_VELOCITY);

/**
 * White Qingshi bottom sheet; only its backdrop is translucent.
 * 只有顶部把手和标题这一条能拖：往下拖跟手，背景跟着变淡，松手按距离决定关闭或收回。
 * 进入时从屏幕正下方垂直向上滑入并同步淡入遮罩，退出时反向滑出并同步淡出。
 * 不接管内容区滚动。关闭按钮、点背景遮罩和系统返回键照常可用。
 */
export function Sheet({ visible, title, onClose, children, closeDisabled = false, restoreFocusOnClose = true, opaque = false, radius = 28, keyboardAware = false, stickToEnd = false, lead, subtitle, footer }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; closeDisabled?: boolean; restoreFocusOnClose?: boolean; opaque?: boolean; radius?: number; keyboardAware?: boolean; /** 内容变长时自动滚到底（对话）。 */ stickToEnd?: boolean; /** 标题左侧的标识（如图标圆章）。 */ lead?: ReactNode; /** 标题下方的一行说明。 */ subtitle?: string; footer?: ReactNode }) {
  const { colors, reduceMotion, restoreFocus } = useMoonlight();
  const inset = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const screenHeight = Dimensions.get('screen').height;
  const fallbackTravel = Math.max(360, Math.ceil(Math.max(windowHeight, screenHeight) * 0.88));
  const heading = useRef<ComponentRef<typeof Text> | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView> | null>(null);
  useEffect(() => {
    if (!visible || !keyboardAware) return;
    const shown = Keyboard.addListener('keyboardDidShow', () => scroll.current?.scrollToEnd({ animated: false }));
    return () => shown.remove();
  }, [visible, keyboardAware]);
  const scrollHeight = useRef(0);
  const [rendered, setRendered] = useState(visible);
  const [dragClose, setDragClose] = useState<{ duration: number; onClose: () => void } | null>(null);
  if (visible && !rendered) setRendered(true);
  else if (!visible) {
    if (dragClose) setDragClose(null);
    if (reduceMotion && rendered) setRendered(false);
  }
  const [measuredTravel, setMeasuredTravel] = useState<number | null>(null);
  const travel = measuredTravel ?? fallbackTravel;
  const measuredHeight = useRef(0);
  // 0 = 完全收在屏幕底边下方且遮罩透明；1 = 完全贴底展开且遮罩不透明。
  const progress = useTransitionProgress(visible && reduceMotion ? 1 : 0);
  const backdrop = useBackdropStyle(progress.value);
  const slide = useSlideStyle(progress.value, 'y', travel);
  const wasVisible = useRef(false);

  useLayoutEffect(() => {
    if (reduceMotion || !rendered) {
      progress.setValue(visible ? 1 : 0);
      return;
    }
    progress.animate({ toValue: visible ? 1 : 0, duration: SHEET_TRANSITION_MS, easing: visible ? 'out' : 'in' }, () => {
      if (!visible) setRendered(false);
      else if (measuredHeight.current > 0) setMeasuredTravel(measuredHeight.current);
    });
    return progress.stop;
  }, [visible, rendered, reduceMotion, progress]);

  useLayoutEffect(() => {
    if (!dragClose) return;
    // The parent still sees an open sheet until the accepted dismissal completes.
    const finish = () => {
      setDragClose(null);
      setRendered(false);
      dragClose.onClose();
    };
    if (reduceMotion) {
      progress.setValue(0);
      finish();
    } else {
      progress.animate({ toValue: 0, duration: dragClose.duration, easing: 'out' }, finish);
    }
    return progress.stop;
  }, [dragClose, reduceMotion, progress]);

  useEffect(() => {
    const closing = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (!closing || !restoreFocusOnClose) return;
    const timer = setTimeout(restoreFocus, reduceMotion ? 0 : SHEET_TRANSITION_MS);
    return () => clearTimeout(timer);
  }, [visible, reduceMotion, restoreFocus, restoreFocusOnClose]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => !closeDisabled && visible && g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderGrant: () => {
      setDragClose(null);
      progress.stop();
    },
    onPanResponderMove: (_, g) => {
      if (!visible) return;
      const distance = Math.max(1, travel);
      progress.setValue(Math.max(0, Math.min(1, 1 - Math.max(0, g.dy) / distance)));
    },
    onPanResponderRelease: (_, g) => {
      if (!visible) return;
      const distance = Math.max(1, travel);
      if (shouldDismissSheet(g.dy, g.vy)) {
        if (reduceMotion) { onClose(); return; }
        const remaining = Math.max(0, 1 - Math.max(0, g.dy) / distance);
        const duration = Math.max(120, Math.round(SHEET_TRANSITION_MS * remaining));
        setDragClose({ duration, onClose });
        return;
      }
      if (reduceMotion) { progress.setValue(1); return; }
      progress.animate({ toValue: 1, duration: 200, easing: 'out' });
    },
    onPanResponderTerminate: () => {
      if (!visible) return;
      setDragClose(null);
      if (reduceMotion) { progress.setValue(1); return; }
      progress.animate({ toValue: 1, duration: 200, easing: 'out' });
    },
  }), [closeDisabled, visible, travel, progress, reduceMotion, onClose]);

  const Overlay = keyboardAware ? KeyboardAvoidingView : View;
  if (!rendered) return null;
  return <Modal testID="sheet-modal" transparent visible={rendered} statusBarTranslucent animationType="none"
    onRequestClose={() => { if (!closeDisabled) onClose(); }} onShow={() => { if (heading.current) AccessibilityInfo.sendAccessibilityEvent?.(heading.current, 'focus'); }}>
    <Overlay testID={keyboardAware ? 'keyboard-aware-sheet' : undefined} pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      style={s.overlay} {...(keyboardAware ? { behavior: Platform.OS === 'ios' ? 'padding' as const : 'height' as const } : {})}>
      <TransitionView testID="sheet-backdrop" pointerEvents="none" style={[StyleSheet.absoluteFill, s.backdrop, backdrop]} />
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} disabled={closeDisabled || !visible} accessibilityState={{ disabled: closeDisabled }} accessibilityRole="button" accessibilityLabel={`关闭${title}`} />
      {/* 与 Surface 同样的实底白卡；垂直位移走原生驱动，无缩放与过度回弹。 */}
      <TransitionView testID="sheet-panel"
        onLayout={(event) => { const h = Math.ceil(event.nativeEvent.layout.height); if (h > 0) measuredHeight.current = h; }}
        style={[s.panel, { borderTopLeftRadius: radius, borderTopRightRadius: radius, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }, opaque && {backgroundColor:'#FFFFFF'}, { marginTop: inset.top + 20, paddingBottom: Math.max(inset.bottom, 16) }, slide]}>
          <View testID="sheet-drag-handle" {...pan.panHandlers}>
            <View style={s.handle} /><View style={s.header}>{lead}<View style={s.titleBlock}><Text ref={heading} accessible accessibilityRole="header" style={[s.title, { color: colors.ink }]}>{title}</Text>
              {subtitle ? <Text style={[s.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}</View>
              <SurfaceIconButton compact icon="close" label={`关闭${title}`} disabled={closeDisabled || !visible} onPress={onClose} />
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
      </TransitionView>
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
