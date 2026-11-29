import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { getLogEntries, logger, registerSecretForRedaction } from '../src/infrastructure/logging/logger.ts';
import { redactSecrets } from '../src/infrastructure/logging/redact.ts';
import { TEST_KEY } from './helpers/nodeAdapters.ts';

describe('日志脱敏', () => {
  test('redactSecrets 去除 sk- 前缀 Key、Bearer 头、图片 data URL', () => {
    const s = redactSecrets(`Authorization: Bearer ${TEST_KEY} key=${TEST_KEY} img=data:image/jpeg;base64,QUJDRA==`);
    assert.ok(!s.includes(TEST_KEY));
    assert.ok(!s.includes('QUJDRA=='));
    assert.match(s, /Bearer \[REDACTED\]/);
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
