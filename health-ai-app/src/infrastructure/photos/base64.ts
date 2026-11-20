/** 保留 atob 的输入校验，直接写入摘要所需的字节缓冲区。 */
export function decodePhotoBase64(base64: string): Uint8Array<ArrayBuffer> {
  const decoded = atob(base64);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes;
}
