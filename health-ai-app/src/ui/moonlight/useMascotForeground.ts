import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const noop = () => {};
const subscribeDisabled = () => noop;

function subscribe(onChange: () => void) {
  if (!AppState.isAvailable) return noop;
  const subscription = AppState.addEventListener('change', onChange);
  return () => subscription.remove();
}

function isForeground() {
  const state = AppState.currentState;
  return !state || state === 'active' || state === 'unknown';
}

export function useMascotForeground(enabled: boolean) {
  return useSyncExternalStore(enabled ? subscribe : subscribeDisabled, isForeground, isForeground);
}
