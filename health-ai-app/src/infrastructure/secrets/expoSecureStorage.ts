import * as SecureStore from 'expo-secure-store';

import type { SecretStorage } from './apiKeyStore.ts';
import { isSingleRequestTestMode } from '../../config/featureFlags.ts';

// WHEN_UNLOCKED_THIS_DEVICE_ONLY：iOS 下不随备份迁移；Android 由 Keystore 加密，
// 并在 app.json 中关闭 allowBackup，避免 Android 自动备份带走 SecureStore 数据。
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const webPreview = __DEV__ && process.env.EXPO_OS === "web";

const scopedKey = (key: string) => isSingleRequestTestMode() ? `single.${key}` : key;

export const expoSecureStorage: SecretStorage = {
  getItemAsync: async (key) => webPreview ? null : SecureStore.getItemAsync(scopedKey(key), OPTIONS),
  setItemAsync: async (key, value) => {
    if (webPreview) throw new Error("网页预览不保存真实 API Key");
    await SecureStore.setItemAsync(scopedKey(key), value, OPTIONS);
  },
  deleteItemAsync: async (key) => {
    if (!webPreview) await SecureStore.deleteItemAsync(scopedKey(key), OPTIONS);
  },
};
