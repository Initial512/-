import { expect, jest, test } from '@jest/globals';
import { join } from 'node:path';
import { makeTempDir, openNodeDb } from './helpers/nodeAdapters.ts';

test('standalone builds accept a clean account registry and still protect previously claimed history', async () => {
  const temp = makeTempDir('legacy-archive-guard-');
  const opened = await openNodeDb(join(temp.dir, 'account_registry.sqlite'));
  jest.doMock('expo-sqlite', () => ({
    defaultDatabaseDirectory: temp.dir,
    openDatabaseAsync: async () => ({ ...opened.db, closeAsync: async () => undefined }),
  }));
  jest.doMock('expo-file-system', () => ({ File: class { readonly exists = true; } }));
  try {
    await jest.isolateModulesAsync(async () => {
      const { assertLegacyDatabaseUnclaimed } = jest.requireActual<typeof import('../src/infrastructure/accounts/archiveGuard.ts')>('../src/infrastructure/accounts/archiveGuard.ts');
      await opened.db.execAsync('CREATE TABLE account_datasets (owner_user_id TEXT)');
      await expect(assertLegacyDatabaseUnclaimed()).resolves.toBeUndefined();
      await opened.db.execAsync("CREATE TABLE datasets (dataset_id TEXT, owner_user_id TEXT); INSERT INTO datasets VALUES ('legacy','legacy-owner')");
      await expect(assertLegacyDatabaseUnclaimed()).rejects.toThrow('本机历史已关联账号');
    });
  } finally {
    opened.close();
    temp.cleanup();
  }
});
