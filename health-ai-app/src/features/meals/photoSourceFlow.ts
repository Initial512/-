/** UI entry only: choosing a source never saves a meal or authorizes an AI request. */
export type PhotoSource = 'camera' | 'library';
export async function selectPhotoSource<T>(source: PhotoSource, ports: {
  requestCameraPermission(): Promise<boolean>;
  camera(): Promise<{ canceled: boolean; assets: T[] | null }>;
  library(): Promise<{ canceled: boolean; assets: T[] | null }>;
}): Promise<{ kind: 'selected'; asset: T } | { kind: 'denied' | 'cancelled' }> {
  if (source === 'camera' && !(await ports.requestCameraPermission())) return { kind: 'denied' };
  const result = source === 'camera' ? await ports.camera() : await ports.library();
  const asset = result.canceled ? undefined : result.assets?.[0];
  return asset ? { kind: 'selected', asset } : { kind: 'cancelled' };
}
