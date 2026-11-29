import * as SecureStore from 'expo-secure-store';

import type { SecretStorage } from './secretStorage.ts';

// WHEN_UNLOCKED_THIS_DEVICE_ONLY：iOS 下不随备份迁移；Android 由 Keystore 加密，
// 并在 app.json 中关闭 allowBackup，避免 Android 自动备份带走 SecureStore 数据。
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const webPreview = __DEV__ && process.env.EXPO_OS === "web";


export const expoSecureStorage: SecretStorage = {
  getItemAsync: async (key) => webPreview ? null : SecureStore.getItemAsync(key, OPTIONS),
  setItemAsync: async (key, value) => {
    if (webPreview) throw new Error("网页预览不使用系统安全存储");
    await SecureStore.setItemAsync(key, value, OPTIONS);
  },
  deleteItemAsync: async (key) => {
    if (!webPreview) await SecureStore.deleteItemAsync(key, OPTIONS);
  },
};
