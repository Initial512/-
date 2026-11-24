import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { getLogEntries, logger, registerSecretForRedaction } from '../src/infrastructure/logging/logger.ts';
import { redactSecrets } from '../src/infrastructure/logging/redact.ts';
import {
  API_KEY_STORAGE_KEY,
  createApiKeyStore,
  maskApiKey,
  validateApiKeyFormat,
} from '../src/infrastructure/secrets/apiKeyStore.ts';
import { TEST_KEY, memorySecretStorage } from './helpers/nodeAdapters.ts';

describe('API Key 存储（BYOK）', () => {
  test('保存 → 读取 → 替换 → 删除', async () => {
    const storage = memorySecretStorage();
    const store = createApiKeyStore(storage);
    assert.deepEqual(await store.status(), { hasKey: false, masked: null });

    const r = await store.save(`  ${TEST_KEY}  `);
    assert.ok(r.ok);
    assert.equal(await store.load(), TEST_KEY, '应去除首尾空格');
    assert.equal(storage.dump().get(API_KEY_STORAGE_KEY), TEST_KEY);

    const replacement = 'sk-replaced999999999999999999999999';
    await store.save(replacement);
    assert.equal(await store.load(), replacement);
    assert.equal(storage.dump().size, 2, '替换后只保存当前 Key 和随机实例');
    assert.equal(await store.verifiedInstance(), null, '替换后不会继承验证');

    await store.remove();
    assert.equal(await store.load(), null);
    assert.equal(storage.dump().size, 0);
  });

  test('保存成功的返回值只包含掩码，不含原文', async () => {
    const store = createApiKeyStore(memorySecretStorage());
    const r = await store.save(TEST_KEY);
    assert.ok(r.ok);
    assert.ok(!r.value.includes(TEST_KEY.slice(0, 10)));
    assert.equal(r.value, maskApiKey(TEST_KEY));
    assert.equal(maskApiKey(TEST_KEY), '****0001');
  });

  test('格式校验', () => {
    assert.equal(validateApiKeyFormat('').ok, false);
    assert.equal(validateApiKeyFormat('short').ok, false);
    assert.equal(validateApiKeyFormat('sk-has space 0000000000000000000').ok, false);
    assert.equal(validateApiKeyFormat('sk-中文中文中文中文中文中文中文中文中文').ok, false);
    assert.equal(validateApiKeyFormat(TEST_KEY).ok, true);
  });

  test('非法格式不会写入存储', async () => {
    const storage = memorySecretStorage();
    const r = await createApiKeyStore(storage).save('bad key');
    assert.equal(r.ok, false);
    assert.equal(storage.dump().size, 0);
  });
});

describe('日志脱敏', () => {
  test('redactSecrets 去除 sk- 前缀 Key、Bearer 头、图片 data URL', () => {
    const s = redactSecrets(`Authorization: Bearer ${TEST_KEY} key=${TEST_KEY} img=data:image/jpeg;base64,QUJDRA==`);
    assert.ok(!s.includes(TEST_KEY));
    assert.ok(!s.includes('QUJDRA=='));
    assert.match(s, /Bearer \[REDACTED\]/);
  });

  test('非 sk- 格式的已登记 Key 也会被精确替换', async () => {
    const odd = 'zzKEYzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz';
    const store = createApiKeyStore(memorySecretStorage());
    await store.save(odd);
    logger.error('something failed', { message: `upstream said ${odd}` });
    logger.info(`event with ${odd}`);
    const dump = JSON.stringify(getLogEntries());
    assert.ok(!dump.includes(odd), dump);
    await store.remove();
  });

  test('替换 Key 后旧密钥和账号令牌仍持续脱敏', () => {
    const previous = 'previous-private-secret';
    const current = 'current-private-secret';
    registerSecretForRedaction(previous);
    registerSecretForRedaction(current);
    registerSecretForRedaction('account-access-token');
    logger.error('multiple credentials', { previous, current, token: 'account-access-token' });
    const after = JSON.stringify(getLogEntries());
    assert.ok(!after.includes(previous));
    assert.ok(!after.includes(current));
    assert.ok(!after.includes('account-access-token'));
  });
});
