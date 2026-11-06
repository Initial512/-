/** 根据主图相对路径得到缩略图相对路径；URI 由调用方转换。 */
export function thumbRelativePath(relativePath: string): string {
  return relativePath.replace(/\.jpg$/, '.thumb.jpg');
}
