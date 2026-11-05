/** Read-only, best-effort presentation policy; never creates an application photo. */
export type AlbumPermission = {granted: boolean; canAskAgain: boolean; accessPrivileges?: 'all' | 'limited' | 'none'};
/**
 * ask=false（默认，进入相机页时）：只读已有权限，不弹窗；用户此刻只想拍照。
 * ask=true（用户点了相册按钮）：用户已表达选相册的意图，才主动申请一次。
 */
export async function readAlbumThumbnail(ports: {
  permission: () => Promise<AlbumPermission>;
  request: () => Promise<AlbumPermission>;
  latest: () => Promise<string | null>;
}, ask = false): Promise<string | null> {
  try {
    let permission = await ports.permission();
    if (!permission.granted && permission.accessPrivileges !== 'limited') {
      // 只有还能再次询问时才主动申请；永久拒绝时不再打扰，直接回退到相册图标。
      if (!ask || !permission.canAskAgain) return null;
      permission = await ports.request();
      if (!permission.granted && permission.accessPrivileges !== 'limited') return null;
    }
    return await ports.latest();
  } catch { return null; }
}
