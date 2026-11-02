/** Read-only, best-effort presentation policy; never creates an application photo. */
export type AlbumPermission = {granted: boolean; canAskAgain: boolean; accessPrivileges?: 'all' | 'limited' | 'none'};
export async function readAlbumThumbnail(ports: {
  permission: () => Promise<AlbumPermission>;
  request: () => Promise<AlbumPermission>;
  latest: () => Promise<string | null>;
}): Promise<string | null> {
  try {
    let permission = await ports.permission();
    if (!permission.granted && permission.accessPrivileges !== 'limited' && permission.canAskAgain) permission = await ports.request();
    if (!permission.granted && permission.accessPrivileges !== 'limited') return null;
    return await ports.latest();
  } catch { return null; }
}
