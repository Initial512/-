/**
 * 异步递归枚举私有照片目录。旧 Directory.list() 在 JS 线程同步构造每个 File/Directory，
 * 大目录会阻塞首屏交互。这里只传文件名和类型，不构造原生共享对象；stat 按小批并发，
 * 每批 await 让出 JS。仍覆盖任意嵌套目录（包括 photos/tmp），不按扩展名猜类型。
 * 枚举/类型检查失败直接抛出：不得将不完整扫描当作成功，更不能基于猜测删除文件。
 */
export interface PhotoTreeReader {
  list(path: string): Promise<string[]>;
  info(path: string): Promise<{ exists: boolean; isDirectory: boolean }>;
}
const BATCH = 32;
export async function listPhotoTree(reader: PhotoTreeReader): Promise<string[]> {
  const root = 'photos';
  const start = await reader.info(root);
  if (!start.exists) return [];
  if (!start.isDirectory) throw new Error('照片目录不可读');
  const directories = [root];
  const files: string[] = [];
  for (let d = 0; d < directories.length; d++) {
    const dir = directories[d]!;
    const entries = await reader.list(dir);
    for (let offset = 0; offset < entries.length; offset += BATCH) {
      const batch = entries.slice(offset, offset + BATCH);
      const checked = await Promise.all(batch.map(async name => {
        if (!name || name === '.' || name === '..' || /[/\\]/.test(name)) throw new Error('照片目录条目无效');
        const path = `${dir}/${name}`;
        return { path, info: await reader.info(path) };
      }));
      for (const { path, info } of checked) {
        if (!info.exists) continue; // 文件可被既有删除操作清除；消失的条目不再需要删除。
        if (info.isDirectory) directories.push(path);
        else files.push(path);
      }
    }
  }
  return files;
}
