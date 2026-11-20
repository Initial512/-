/**
 * 由 metro.config.js 别名注入，勿删：非 native-test 打包时用它替换 transportGate.ts。
 * 静态引用分析会把它判为孤儿；删掉后生产包会失去 transport 防护（真能发请求）。
 *
 * 放行 com.aihealth.mvp.dev 是有意的：dev 变体需要真实调用 DeepSeek 做联调。
 * transportGate.ts（native-test 与 node 测试用）只放行正式包名，两者不同是设计如此，不要「统一」。
 */
import type { FetchLike } from './client.ts';
import { isManagedGatewayEnabled } from '../../config/accountFlags.ts';
import { isSingleRequestTestMode, SINGLE_REQUEST_APPLICATION_ID } from '../../config/featureFlags.ts';

type NativeIdentityGlobal = typeof globalThis & { __aihealthNativeApplicationId?: string };

export function isAllowedDeepSeekApplicationId(id: string | null): boolean {
  if (isManagedGatewayEnabled()) return false;
  if (isSingleRequestTestMode()) return id === SINGLE_REQUEST_APPLICATION_ID;
  return id === 'com.aihealth.mvp' || id === 'com.aihealth.mvp.dev';
}

function readNativeApplicationId(): string | null {
  return (globalThis as NativeIdentityGlobal).__aihealthNativeApplicationId ?? null;
}

/** Fresh module instances can lazily reconstruct the gate from native identity. */
export function createDeepSeekProductionGate(readApplicationId: () => string | null) {
  let applicationId: string | null = null;
  let configured = false;
  return {
    initialize(id: string | null): void {
      if (configured) return;
      applicationId = id;
      configured = true;
    },
    select(injected?: FetchLike): FetchLike | null {
      if (!configured) {
        const nativeApplicationId = readApplicationId();
        if (nativeApplicationId) {
          applicationId = nativeApplicationId;
          configured = true;
        }
      }
      return configured && isAllowedDeepSeekApplicationId(applicationId)
        ? injected ?? globalThis.fetch as unknown as FetchLike
        : null;
    },
  };
}

const gate = createDeepSeekProductionGate(readNativeApplicationId);
export function initializeDeepSeekTransport(id: string | null): void {
  if (id) (globalThis as NativeIdentityGlobal).__aihealthNativeApplicationId = id;
  gate.initialize(id);
}
export const selectDeepSeekTransport = gate.select;
export function isNativeTestBuild(): boolean { return false; }
