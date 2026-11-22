import { expect, jest, test } from '@jest/globals';
import { join } from 'node:path';
import { createApiKeyStore } from '../src/infrastructure/secrets/apiKeyStore.ts';
import { makeTempDir, openNodeDb } from './helpers/nodeAdapters.ts';

test('F-08 production and single-request use different SQLite files and cannot load each other’s Key', async () => {
  const temp = makeTempDir('variant-storage-');
  const dbs: Awaited<ReturnType<typeof openNodeDb>>[] = [];
  const files: string[] = [];
  const secureStore = new Map<string, string>();
  jest.doMock('expo-sqlite', () => ({
    async openDatabaseAsync(name: string) {
      files.push(name);
      const opened = await openNodeDb(join(temp.dir, name));
      dbs.push(opened);
      return { ...opened.db, closeAsync: opened.close };
    },
  }));
  jest.doMock('expo-secure-store', () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'fixture',
    getItemAsync: async (key: string) => secureStore.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { secureStore.set(key, value); },
    deleteItemAsync: async (key: string) => { secureStore.delete(key); },
  }));
  const previous = process.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST;
  async function loadVariant(single: boolean) {
    process.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST = String(single);
    let variant!: {
      db: Awaited<ReturnType<typeof openNodeDb>>['db'];
      keys: ReturnType<typeof createApiKeyStore>;
    };
    await jest.isolateModulesAsync(async () => {
      const { openHealthDatabase } = jest.requireActual<typeof import('../src/infrastructure/persistence/expoSqlite.ts')>('../src/infrastructure/persistence/expoSqlite.ts');
      const { expoSecureStorage } = jest.requireActual<typeof import('../src/infrastructure/secrets/expoSecureStorage.ts')>('../src/infrastructure/secrets/expoSecureStorage.ts');
      variant = { db: await openHealthDatabase(), keys: createApiKeyStore(expoSecureStorage, () => String(single)) };
    });
    return variant;
  }

  try {
    const production = await loadVariant(false);
    await production.keys.save('fixture-production-secret');
    await production.keys.markVerified(1);
    await production.db.runAsync("INSERT INTO app_settings(key,value) VALUES ('variant_fixture','production')");

    const single = await loadVariant(true);
    expect(await single.keys.load()).toBeNull();
    expect(await single.keys.verifiedInstance()).toBeNull();
    expect(await single.db.getFirstAsync("SELECT value FROM app_settings WHERE key='variant_fixture'")).toBeNull();
    await single.keys.save('fixture-single-request-secret');
    await single.keys.markVerified(2);
    await single.db.runAsync("INSERT INTO app_settings(key,value) VALUES ('variant_fixture','single')");

    expect(files).toEqual(['health_data.sqlite', 'health_data_single.sqlite']);
    expect(await production.keys.load()).toBe('fixture-production-secret');
    expect(await production.keys.verifiedInstance()).toBe('false');
    expect(await single.keys.verifiedInstance()).toBe('true');
    expect(await production.db.getFirstAsync("SELECT value FROM app_settings WHERE key='variant_fixture'")).toEqual({ value: 'production' });
    await single.keys.remove();
    expect(await production.keys.load()).toBe('fixture-production-secret');
    await production.keys.remove();
    await single.keys.save('fixture-single-request-secret');
    expect(await production.keys.load()).toBeNull();
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST;
    else process.env.EXPO_PUBLIC_SINGLE_REQUEST_TEST = previous;
    for (const db of dbs) db.close();
    temp.cleanup();
  }
});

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
