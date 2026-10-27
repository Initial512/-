/**
 * 用户 DeepSeek API Key 的存取（BYOK）。
 * 底层由 expo-secure-store（Android Keystore）实现；这里只依赖最小接口，便于单测。
 * 规则：Key 只存在于 SecureStore 与调用期内存中；不写 SQLite、不写日志、不进备份。
 */
import { registerSecretForRedaction } from '../logging/logger.ts';

export interface SecretStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export const API_KEY_STORAGE_KEY = 'deepseek_api_key_v1';

export type KeyValidation = { ok: true; value: string } | { ok: false; reason: string };

/** 只做格式层面的本地校验；Key 是否真实有效必须靠一次真实视觉调用确认 */
export function validateApiKeyFormat(input: string): KeyValidation {
  const v = input.trim();
  if (v.length === 0) return { ok: false, reason: '请输入 API Key' };
  if (v.length < 20 || v.length > 200) return { ok: false, reason: 'Key 长度不正确' };
  if (!/^[\x21-\x7e]+$/.test(v)) return { ok: false, reason: 'Key 含有空格或非法字符' };
  return { ok: true, value: v };
}

/** 仅用于界面提示是否已保存，只暴露末 4 位 */
export function maskApiKey(key: string): string {
  return key.length <= 8 ? '****' : `****${key.slice(-4)}`;
}

export interface ApiKeyStore {
  save(input: string): Promise<KeyValidation>;
  load(): Promise<string | null>;
  remove(): Promise<void>;
  status(): Promise<{ hasKey: boolean; masked: string | null }>;
}

export function createApiKeyStore(storage: SecretStorage): ApiKeyStore {
  return {
    async save(input) {
      const v = validateApiKeyFormat(input);
      if (!v.ok) return v;
      await storage.setItemAsync(API_KEY_STORAGE_KEY, v.value);
      registerSecretForRedaction(v.value);
      return { ok: true, value: maskApiKey(v.value) };
    },
    async load() {
      const k = await storage.getItemAsync(API_KEY_STORAGE_KEY);
      registerSecretForRedaction(k);
      return k;
    },
    async remove() {
      await storage.deleteItemAsync(API_KEY_STORAGE_KEY);
      registerSecretForRedaction(null);
    },
    async status() {
      const k = await storage.getItemAsync(API_KEY_STORAGE_KEY);
      registerSecretForRedaction(k);
      return { hasKey: k !== null, masked: k ? maskApiKey(k) : null };
    },
  };
}
