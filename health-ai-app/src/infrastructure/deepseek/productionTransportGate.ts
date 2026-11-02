import type { FetchLike } from './client.ts';

type NativeIdentityGlobal = typeof globalThis & { __aihealthNativeApplicationId?: string };

export function isAllowedDeepSeekApplicationId(id: string | null): boolean {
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
