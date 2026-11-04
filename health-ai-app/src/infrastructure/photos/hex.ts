/**
 * 字节 → 小写十六进制（照片 SHA-256 摘要转文本的最后一步）。
 *
 * 不要写成 `Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')`：
 * 那会为**每个字节**分配一个字符串元素（8MB 照片 ≈ 800 万个元素）。实测 8MB 输入：
 * 该写法 644ms / 峰值 RSS 701MB，本实现 70ms / 113MB。
 *
 * 做法：先把每个字节的两位十六进制 ASCII 码写进一个 Uint8Array（无逐字节字符串分配），
 * 再按 16K 一段用 String.fromCharCode 拼成字符串。峰值内存 = 2N 字节 + 最终 2N 字符。
 */
const HEX = '0123456789abcdef';
/** 每次 String.fromCharCode.apply 的字符数上限；8192 对 Hermes 的参数个数限制也足够安全。 */
const CHUNK = 8192;

export function toHex(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length) return '';
  const codes = new Uint8Array(bytes.length * 2);
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i]!;
    codes[i * 2] = HEX.charCodeAt(byte >> 4);
    codes[i * 2 + 1] = HEX.charCodeAt(byte & 15);
  }
  let out = '';
  for (let start = 0; start < codes.length; start += CHUNK) {
    out += String.fromCharCode.apply(null, codes.subarray(start, Math.min(start + CHUNK, codes.length)) as unknown as number[]);
  }
  return out;
}
