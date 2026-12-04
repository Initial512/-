import { useMemo, useRef } from 'react';
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { SlideAxis, TransitionTiming } from './transition';

const cubic = { in: Easing.in(Easing.cubic), out: Easing.out(Easing.cubic) };
export const TransitionView = Animated.View;

export function useTransitionProgress(initial: number) {
  const value = useSharedValue(initial);
  const request = useRef(0);
  return useMemo(() => ({
    value,
    setValue(next: number) {
      request.current++;
      value.set(next);
    },
    stop() {
      request.current++;
      cancelAnimation(value);
    },
    animate({ toValue, duration, easing }: TransitionTiming, onFinish?: () => void) {
      const id = ++request.current;
      const finishOnRN = () => {
        if (request.current === id) onFinish?.();
      };
      // withTiming evaluates the cubic at each Android display frame's timestamp.
      value.set(withTiming(toValue, { duration, easing: cubic[easing], reduceMotion: ReduceMotion.Never },
        onFinish && (finished => {
          'worklet';
          if (finished) scheduleOnRN(finishOnRN);
        })));
    },
  }), [value]);
}

export function useSlideStyle(value: SharedValue<number>, axis: SlideAxis, distance: number) {
  return useAnimatedStyle(() => {
    const offset = distance * (1 - value.get());
    return { transform: [axis === 'x' ? { translateX: offset } : { translateY: offset }] };
  });
}

export function useBackdropStyle(value: SharedValue<number>) {
  return useAnimatedStyle(() => ({ opacity: value.get() }));
}
