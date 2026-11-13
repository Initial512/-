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
/**
 * W1-11：「已验证」标记（真实测试请求成功的时刻）。和 Key 放在同一个安全存储里，跟着 Key 的生命周期走：
 * 保存 / 替换 / 删除 Key 时一起清掉。不进 SQLite，不含 Key。
 */
export const API_KEY_VERIFIED_STORAGE_KEY = 'deepseek_api_key_verified_at_v1';
export const API_KEY_INSTANCE_STORAGE_KEY = 'deepseek_api_key_instance_v1';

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
  /** 只在真实测试请求成功后调用 */
  markVerified(at: number): Promise<void>;
  verifiedAt(): Promise<number | null>;
  /** 只有实例和验证记录一致时才能用于费用授权；旧 Key 需要重新测试。 */
  verifiedInstance(): Promise<string | null>;
  /** 每次读取安全存储；instance 为空时 Key 不能用于费用授权，不做内存缓存。 */
  loadVerified(): Promise<{ key: string | null; instance: string | null }>;
}

export function createApiKeyStore(storage: SecretStorage, newInstance: () => string = () => globalThis.crypto.randomUUID()): ApiKeyStore {
  /** 一次读出实例与验证时刻；verifiedAt 复用同一次读取，不再重读验证标记。 */
  async function readVerified(): Promise<{ key: string | null; instance: string | null; at: number | null }> {
    const [key, instance, verified] = await Promise.all([
      storage.getItemAsync(API_KEY_STORAGE_KEY), storage.getItemAsync(API_KEY_INSTANCE_STORAGE_KEY),
      storage.getItemAsync(API_KEY_VERIFIED_STORAGE_KEY),
    ]);
    registerSecretForRedaction(key);
    if (!key || !instance || instance === 'pending' || !verified?.startsWith(`${instance}:`)) return { key, instance: null, at: null };
    const at = Number(verified.slice(instance.length + 1));
    return Number.isFinite(at) && at > 0 ? { key, instance, at } : { key, instance: null, at: null };
  }
  async function verifiedInstance(): Promise<string | null> {
    return (await readVerified())?.instance ?? null;
  }
  return {
    async save(input) {
      const v = validateApiKeyFormat(input);
      if (!v.ok) return v;
      // 先失效，再更换 Key，最后发布随机实例。任何中断均无法复用旧授权。
      await storage.setItemAsync(API_KEY_INSTANCE_STORAGE_KEY, 'pending');
      await storage.deleteItemAsync(API_KEY_VERIFIED_STORAGE_KEY);
      await storage.setItemAsync(API_KEY_STORAGE_KEY, v.value);
      await storage.setItemAsync(API_KEY_INSTANCE_STORAGE_KEY, newInstance());
      registerSecretForRedaction(v.value);
      return { ok: true, value: maskApiKey(v.value) };
    },
    async load() {
      const k = await storage.getItemAsync(API_KEY_STORAGE_KEY);
      registerSecretForRedaction(k);
      return k;
    },
    async remove() {
      await storage.setItemAsync(API_KEY_INSTANCE_STORAGE_KEY, 'pending');
      await storage.deleteItemAsync(API_KEY_STORAGE_KEY);
      await storage.deleteItemAsync(API_KEY_VERIFIED_STORAGE_KEY);
      await storage.deleteItemAsync(API_KEY_INSTANCE_STORAGE_KEY);
      registerSecretForRedaction(null);
    },
    async status() {
      const k = await storage.getItemAsync(API_KEY_STORAGE_KEY);
      registerSecretForRedaction(k);
      return { hasKey: k !== null, masked: k ? maskApiKey(k) : null };
    },
    async markVerified(at) {
      if (!(await storage.getItemAsync(API_KEY_STORAGE_KEY))) return;
      let instance = await storage.getItemAsync(API_KEY_INSTANCE_STORAGE_KEY);
      if (!instance || instance === 'pending') {
        // 旧 Key 或未完成的写入须经用户主动重新测试后建立新实例。
        instance = newInstance();
        await storage.setItemAsync(API_KEY_INSTANCE_STORAGE_KEY, instance);
      }
      await storage.setItemAsync(API_KEY_VERIFIED_STORAGE_KEY, `${instance}:${Math.trunc(at)}`);
    },
    async verifiedAt() {
      return (await readVerified())?.at ?? null;
    },
    verifiedInstance,
    async loadVerified() {
      const { key, instance } = await readVerified();
      return { key, instance };
    },
  };
}
