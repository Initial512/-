import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { useFonts } from 'expo-font';
import { Nunito_600SemiBold } from '@expo-google-fonts/nunito/600SemiBold';
import { Nunito_800ExtraBold } from '@expo-google-fonts/nunito/800ExtraBold';
import { AccessibilityInfo, View } from 'react-native';

const qingshiPalette = { background: '#F6F9FC', surface: '#FFFFFF', tint: '#F0F5FA', edge: '#FFFFFF',
  ink: '#17243B', muted: '#5F6B7E', outline: '#788598', pressed: '#E8F1FA', focus: '#245FAF',
  error: '#B83D45', rule: '#EAF0F5', warning: '#925A16' };

type Theme = { colors: typeof qingshiPalette; numberFontLoaded: boolean; reduceMotion: boolean;
  rememberFocus: (ref: RefObject<ComponentRef<typeof View> | null>) => void; restoreFocus: () => void };
const Context = createContext<Theme | null>(null);

export function MoonlightProvider({ children }: { children: ReactNode }) {
  const [numberFontLoaded] = useFonts({ Nunito_800ExtraBold, Nunito_600SemiBold });
  const [reduceMotion, setReduceMotion] = useState(true);
  const opener = useRef<RefObject<ComponentRef<typeof View> | null> | null>(null);
  const rememberFocus = useCallback((ref: RefObject<ComponentRef<typeof View> | null>) => { opener.current = ref; }, []);
  const restoreFocus = useCallback(() => { const node = opener.current?.current; if (node) AccessibilityInfo.sendAccessibilityEvent?.(node, 'focus'); }, []);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(v => { if (active) setReduceMotion(v); }).catch(() => undefined);
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { active = false; motion.remove(); };
  }, []);
  const value = useMemo(() => ({ colors: qingshiPalette, numberFontLoaded, reduceMotion, rememberFocus, restoreFocus }),
    [numberFontLoaded, reduceMotion, rememberFocus, restoreFocus]);
  return <Context.Provider value={value}>
    {children}
  </Context.Provider>;
}
export function useMoonlight() {
  const value = useContext(Context);
  if (!value) throw new Error('MoonlightProvider is required');
  return value;
}
