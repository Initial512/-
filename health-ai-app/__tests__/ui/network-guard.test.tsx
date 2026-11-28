import { expect, test } from '@jest/globals';
import { fetch as expoFetch } from 'expo/fetch';

const externalAddress = 'https://s10-external.invalid/';
type GuardedFetch = typeof fetch & { __qingshiExternalNetworkGuard?: boolean };

test('Jest entry guards both global fetch and expo fetch before transport', async () => {
  expect((globalThis.fetch as GuardedFetch).__qingshiExternalNetworkGuard).toBe(true);
  expect((expoFetch as GuardedFetch).__qingshiExternalNetworkGuard).toBe(true);
  await expect(globalThis.fetch(externalAddress)).rejects.toMatchObject({ code: 'ERR_TEST_EXTERNAL_NETWORK' });
  await expect(expoFetch(externalAddress)).rejects.toMatchObject({ code: 'ERR_TEST_EXTERNAL_NETWORK' });
});
