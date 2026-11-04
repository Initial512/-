/** Read-only, best-effort presentation policy; never creates an application photo. */
export type AlbumPermission = {granted: boolean; canAskAgain: boolean; accessPrivileges?: 'all' | 'limited' | 'none'};
export async function readAlbumThumbnail(ports: {
  permission: () => Promise<AlbumPermission>;
  request: () => Promise<AlbumPermission>;
  latest: () => Promise<string | null>;
}): Promise<string | null> {
  try {
    let permission = await ports.permission();
    if (!permission.granted && permission.accessPrivileges !== 'limited') {
      // 只有还能再次询问时才主动申请；永久拒绝时不再打扰，直接回退到相册图标。
      if (!permission.canAskAgain) return null;
      permission = await ports.request();
      if (!permission.granted && permission.accessPrivileges !== 'limited') return null;
    }
    return await ports.latest();
  } catch { return null; }
}
