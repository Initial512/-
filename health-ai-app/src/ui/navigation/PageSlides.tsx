import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useMoonlight } from '../moonlight/theme.tsx';
import { BackScope } from './BackContext.tsx';

export const PAGE_SLIDE_MS = 250;
const enterEasing = Easing.out(Easing.cubic);
const exitEasing = Easing.in(Easing.cubic);

type Page = { key: string };
type Layer<T> = { page: T; depth: number };

/** Full-width page layers. The navigation stack changes immediately; only the exiting view stays mounted. */
export function PageSlides<T extends Page>({ pages, renderPage }: {
  pages: readonly T[];
  renderPage: (page: T) => ReactNode;
}) {
  const { reduceMotion } = useMoonlight();
  const { width } = useWindowDimensions();
  const [state, setState] = useState<{ pages: readonly T[]; exiting: Layer<T>[] }>({ pages, exiting: [] });
  if (state.pages !== pages) {
    const keys = new Set(pages.map(page => page.key));
    const exiting = reduceMotion ? [] : [
      ...state.exiting,
      ...state.pages.map((page, depth) => ({ page, depth })),
    ].filter(({ page }) => !keys.has(page.key));
    setState({ pages, exiting });
  }
  const removeExited = useCallback((key: string) => {
    setState(previous => ({ ...previous, exiting: previous.exiting.filter(({ page }) => page.key !== key) }));
  }, []);
  const activeKey = pages.at(-1)?.key;
  const layers = [
    ...state.exiting.map(layer => ({ ...layer, present: false })),
    ...pages.map((page, depth) => ({ page, depth, present: true })),
  ].sort((a, b) => a.depth - b.depth);
  if (!layers.length) return null;
  return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.viewport]}>
    {layers.map(({ page, present }) => <PageLayer key={page.key} pageKey={page.key} width={width}
      active={present && page.key === activeKey} present={present} reduceMotion={reduceMotion} onExited={removeExited}>
      {renderPage(page)}
    </PageLayer>)}
  </View>;
}

function PageLayer({ pageKey, width, active, present, reduceMotion, onExited, children }: {
  pageKey: string; width: number; active: boolean; present: boolean; reduceMotion: boolean;
  onExited: (key: string) => void; children: ReactNode;
}) {
  const [progress] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const translateX = useMemo(() => progress.interpolate({ inputRange: [0, 1], outputRange: [width, 0] }), [progress, width]);
  useLayoutEffect(() => {
    if (reduceMotion) {
      if (present) progress.setValue(1);
      else onExited(pageKey);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: present ? 1 : 0,
      duration: PAGE_SLIDE_MS,
      easing: present ? enterEasing : exitEasing,
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    let current = true;
    animation.start(({ finished }) => { if (current && finished && !present) onExited(pageKey); });
    return () => { current = false; animation.stop(); };
  }, [present, reduceMotion, onExited, pageKey, progress]);

  return <Animated.View pointerEvents={active ? 'auto' : 'none'} accessibilityElementsHidden={!active}
    importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    style={[StyleSheet.absoluteFill, { transform: [{ translateX }] }]}>
    <BackScope active={active}>{children}</BackScope>
  </Animated.View>;
}

const styles = StyleSheet.create({ viewport: { overflow: 'hidden' } });
