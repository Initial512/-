import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { toHex } from '../src/infrastructure/photos/hex.ts';

/** 用 Node 的 Buffer 作为十六进制基准，覆盖块边界与空输入。 */
function reference(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('hex');
}

describe('字节转十六进制（照片 SHA-256 前一步）', () => {
  test('空输入与单字节', () => {
    assert.equal(toHex(new Uint8Array(0)), '');
    assert.equal(toHex(new Uint8Array([0])), '00');
    assert.equal(toHex(new Uint8Array([0x0f])), '0f');
    assert.equal(toHex(new Uint8Array([0xff])), 'ff');
  });

  test('块边界前后与 Buffer 结果逐字一致', () => {
    for (const size of [1, 8191, 8192, 8193, 16384, 16385]) {
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + 7) & 0xff;
      assert.equal(toHex(bytes), reference(bytes), `size=${size}`);
    }
  });

  test('接受 ArrayBuffer 且不改写输入', () => {
    const bytes = new Uint8Array([1, 2, 3, 254]);
    assert.equal(toHex(bytes.buffer), '010203fe');
    assert.deepEqual([...bytes], [1, 2, 3, 254]);
  });

  test('4MB 照片级别输入仍与 Buffer 一致', () => {
    const bytes = new Uint8Array(4 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = i & 0xff;
    assert.equal(toHex(bytes), reference(bytes));
  });
});
