import * as SecureStore from 'expo-secure-store';

import type { SecretStorage } from './apiKeyStore.ts';

// WHEN_UNLOCKED_THIS_DEVICE_ONLY：iOS 下不随备份迁移；Android 由 Keystore 加密，
// 并在 app.json 中关闭 allowBackup，避免 Android 自动备份带走 SecureStore 数据。
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const expoSecureStorage: SecretStorage = {
  getItemAsync: (key) => SecureStore.getItemAsync(key, OPTIONS),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};
