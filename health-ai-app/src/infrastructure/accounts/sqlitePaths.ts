/** expo-sqlite exposes Android directories as filesystem paths; File requires an absolute URI. */
export function sqliteDirectoryUri(path: string) {
  if (path.startsWith('file:///')) return path;
  if (path.startsWith('/')) return `file://${path}`;
  throw new Error('SQLite目录不是本机绝对路径');
}
