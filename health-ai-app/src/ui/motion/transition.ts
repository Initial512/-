import { useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform } from 'react-native';

export type SlideAxis = 'x' | 'y';
export type TransitionTiming = { toValue: number; duration: number; easing: 'in' | 'out' };

const cubic = { in: Easing.in(Easing.cubic), out: Easing.out(Easing.cubic) };
export const TransitionView = Animated.View;

export function useTransitionProgress(initial: number) {
  const [value] = useState(() => new Animated.Value(initial));
  const request = useRef(0);
  return useMemo(() => ({
    value,
    setValue(next: number) {
      request.current++;
      value.setValue(next);
    },
    stop() {
      request.current++;
      value.stopAnimation();
    },
    animate({ toValue, duration, easing }: TransitionTiming, onFinish?: () => void) {
      const id = ++request.current;
      Animated.timing(value, {
        toValue, duration, easing: cubic[easing], useNativeDriver: Platform.OS !== 'web', isInteraction: false,
      }).start(({ finished }) => {
        if (finished && request.current === id) onFinish?.();
      });
    },
  }), [value]);
}

export function useSlideStyle(value: Animated.Value, axis: SlideAxis, distance: number) {
  const offset = useMemo(() => value.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }), [value, distance]);
  return { transform: [axis === 'x' ? { translateX: offset } : { translateY: offset }] };
}

export function useBackdropStyle(value: Animated.Value) {
  return { opacity: value };
}
