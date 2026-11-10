export function cameraPermissionState(permission: { granted: boolean; canAskAgain: boolean } | null): 'loading' | 'ready' | 'request' | 'settings' {
  if (!permission) return 'loading';
  if (permission.granted) return 'ready';
  return permission.canAskAgain ? 'request' : 'settings';
}
