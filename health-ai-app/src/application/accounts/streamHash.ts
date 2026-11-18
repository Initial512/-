/** Incremental SHA-256 for local backup integrity. Not a password/token hash. */
const K = new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
]);
const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
export class StreamingSha256 {
  private h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  private block = new Uint8Array(64); private w = new Uint32Array(64);
  private used = 0; private length = 0; private done = false;
  private compress(data: Uint8Array, offset: number) {
    const w = this.w;
    for (let i = 0; i < 16; i++) { const p = offset + i * 4; w[i] = (data[p]! << 24) | (data[p + 1]! << 16) | (data[p + 2]! << 8) | data[p + 3]!; }
    for (let i = 16; i < 64; i++) { const x = w[i - 15]!; const y = w[i - 2]!; w[i] = w[i - 16]! + (r(x,7) ^ r(x,18) ^ (x >>> 3)) + w[i - 7]! + (r(y,17) ^ r(y,19) ^ (y >>> 10)); }
    const state = this.h;
    let a=state[0]!,b=state[1]!,c=state[2]!,d=state[3]!,e=state[4]!,f=state[5]!,g=state[6]!,h=state[7]!;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e,6) ^ r(e,11) ^ r(e,25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const t2 = ((r(a,2) ^ r(a,13) ^ r(a,22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;
    }
    state[0]=state[0]!+a;state[1]=state[1]!+b;state[2]=state[2]!+c;state[3]=state[3]!+d;
    state[4]=state[4]!+e;state[5]=state[5]!+f;state[6]=state[6]!+g;state[7]=state[7]!+h;
  }
  update(data: Uint8Array) {
    if (this.done) throw new Error('哈希已结束');
    this.length += data.length;
    let offset = 0;
    if (this.used) { const n = Math.min(64 - this.used, data.length); this.block.set(data.subarray(0,n), this.used); this.used += n; offset = n; if (this.used === 64) { this.compress(this.block,0); this.used=0; } }
    while (offset + 64 <= data.length) { this.compress(data,offset); offset += 64; }
    if (offset < data.length) { this.block.set(data.subarray(offset),0); this.used = data.length - offset; }
    return this;
  }
  hex() {
    if (this.done) throw new Error('哈希已结束');
    const bytes = this.length; const padding = new Uint8Array(this.used < 56 ? 64 - this.used : 128 - this.used);
    padding[0] = 0x80;
    const view = new DataView(padding.buffer); view.setUint32(padding.length - 8, Math.floor(bytes / 0x20000000)); view.setUint32(padding.length - 4, (bytes * 8) >>> 0);
    this.update(padding); this.done = true;
    return Array.from(this.h, n => n.toString(16).padStart(8,'0')).join('');
  }
}
export const HASH_CHUNK_BYTES = 64 * 1024;
export interface HashReader { readBytes(length: number): Promise<Uint8Array>; close(): void }
export async function hashReader(reader: HashReader, expectedSize: number): Promise<string> {
  const hash = new StreamingSha256(); let count = 0;
  try {
    for (;;) {
      const bytes = await reader.readBytes(HASH_CHUNK_BYTES);
      if (!bytes.length) break;
      if (bytes.length > HASH_CHUNK_BYTES) throw new Error('文件读取超过分块限制');
      count += bytes.length; if (count > expectedSize) throw new Error('文件大小已变化');
      hash.update(bytes);
    }
    if (count !== expectedSize) throw new Error('文件读取不完整');
    return hash.hex();
  } finally { reader.close(); }
}
