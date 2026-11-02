import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';

const ouraPalette = { background: '#101316', surface: '#1A1E22', tint: '#22272B', edge: '#30363A',
  ink: '#F2F1EC', muted: '#A5ABB0', outline: '#7F878B', pressed: '#30383C', focus: '#A7BEC8',
  error: '#E3A6A4', rule: '#30363A', warning: '#CDBD98' };
export const palettes = { light: ouraPalette, dark: ouraPalette };

type Theme = { colors: typeof palettes.light; dark: boolean; reduceMotion: boolean; reducedGlass: boolean;
  setReducedGlass: (value: boolean) => void; canBlur: boolean;
  rememberFocus: (ref: RefObject<ComponentRef<typeof View> | null>) => void; restoreFocus: () => void };
const Context = createContext<Theme | null>(null);

export function MoonlightProvider({ children }: { children: ReactNode }) {
  const dark = true;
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
  const canBlur = false;
  void highContrast;
  return <Context.Provider value={{ colors: dark ? palettes.dark : palettes.light, dark, reduceMotion, reducedGlass, setReducedGlass, canBlur, rememberFocus, restoreFocus }}>
    {children}
  </Context.Provider>;
}
export function useMoonlight() {
  const value = useContext(Context);
  if (!value) throw new Error('MoonlightProvider is required');
  return value;
}
