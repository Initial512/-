import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Platform, useColorScheme, View } from 'react-native';

export const palettes = {
  light: { background: '#F4F6FC', surface: '#F4F6FB', tint: 'rgba(244,246,251,0.88)', edge: 'rgba(255,255,255,0.9)',
    ink: '#202A3D', muted: '#535B70', outline: '#7A8499', pressed: '#DDE3F0', focus: '#4659A1', error: '#9F303B', rule: '#D3D9E7', warning: '#765019' },
  dark: { background: '#181B24', surface: '#292F3F', tint: 'rgba(41,47,63,0.88)', edge: 'rgba(211,220,241,0.35)',
    ink: '#F0F3FA', muted: '#CDD4E5', outline: '#A9B3C9', pressed: '#3B465E', focus: '#B8C7FF', error: '#FFBDC6', rule: '#4A5369', warning: '#F2CD92' },
};
type Theme = { colors: typeof palettes.light; dark: boolean; reduceMotion: boolean; reducedGlass: boolean;
  setReducedGlass: (value: boolean) => void; canBlur: boolean;
  rememberFocus: (ref: RefObject<ComponentRef<typeof View> | null>) => void; restoreFocus: () => void };
const Context = createContext<Theme | null>(null);

export function MoonlightProvider({ children }: { children: ReactNode }) {
  const dark = useColorScheme() === 'dark';
  const [reduceMotion, setReduceMotion] = useState(true);
  const [highContrast, setHighContrast] = useState(false);
  const [reducedGlass, setReducedGlass] = useState(false);
  const opener = useRef<RefObject<ComponentRef<typeof View> | null> | null>(null);
  const rememberFocus = useCallback((ref: RefObject<ComponentRef<typeof View> | null>) => { opener.current = ref; }, []);
  const restoreFocus = useCallback(() => { const node = opener.current?.current; if (node) AccessibilityInfo.sendAccessibilityEvent(node, 'focus'); }, []);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(v => { if (active) setReduceMotion(v); }).catch(() => undefined);
    if (Platform.OS === 'android') void AccessibilityInfo.isHighTextContrastEnabled()
      .then(v => { if (active) setHighContrast(v); }).catch(() => undefined);
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    const contrast = AccessibilityInfo.addEventListener('highTextContrastChanged', setHighContrast);
    return () => { active = false; motion.remove(); contrast.remove(); };
  }, []);
  const canBlur = !reducedGlass && !highContrast && (Platform.OS !== 'android' || Number(Platform.Version) >= 31);
  return <Context.Provider value={{ colors: dark ? palettes.dark : palettes.light, dark, reduceMotion, reducedGlass, setReducedGlass, canBlur, rememberFocus, restoreFocus }}>
    {children}
  </Context.Provider>;
}
export function useMoonlight() {
  const value = useContext(Context);
  if (!value) throw new Error('MoonlightProvider is required');
  return value;
}
