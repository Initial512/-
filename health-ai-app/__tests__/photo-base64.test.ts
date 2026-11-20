import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { decodePhotoBase64 } from '../src/infrastructure/photos/base64.ts';

test('托管照片摘要输入在所有字节值和补位长度下逐字节一致', () => {
  for (const length of [0, 256, 257, 258]) {
    const input = Uint8Array.from({ length }, (_, i) => i % 256);
    const encoded = Buffer.from(input).toString('base64');
    const decoded = decodePhotoBase64(encoded);
    assert.deepEqual(decoded, input);
    assert.equal(createHash('sha256').update(decoded).digest('hex'), createHash('sha256').update(input).digest('hex'));
  }
});

test('托管照片摘要仍拒绝非法 base64 输入', () => {
  for (const encoded of ['a', 'AA=A', 'a@=', '___-']) {
    assert.throws(() => decodePhotoBase64(encoded), { name: 'InvalidCharacterError' });
  }
});
