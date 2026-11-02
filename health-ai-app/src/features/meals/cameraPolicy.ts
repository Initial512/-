/** Presentation policy only. Saving/consent remains owned by submitPhoto and keyGate. */
export function photoReviewMode(hasKey: boolean | null, verified: boolean): 'save_first' | 'consent' | 'local_only' {
  if (hasKey === false) return 'save_first';
  return hasKey && verified ? 'consent' : 'local_only';
}
export function cameraPermissionState(permission: { granted: boolean; canAskAgain: boolean } | null): 'loading' | 'ready' | 'request' | 'settings' {
  if (!permission) return 'loading';
  if (permission.granted) return 'ready';
  return permission.canAskAgain ? 'request' : 'settings';
}
