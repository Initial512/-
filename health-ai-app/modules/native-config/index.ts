import { requireOptionalNativeModule } from 'expo-modules-core';
import { createNativeConfigReader } from '../../src/infrastructure/config/nativeConfig.ts';
// A missing module (including Expo Go / old APK) must not fall back to Dimensions.
const module = requireOptionalNativeModule<{
  applicationId?: string;
  getSnapshot(requestId: string): Promise<unknown>;
  isSyncDiagnosticAvailable?(): boolean;
  emitSyncDiagnostic?(lines: string[]): void;
}>('NativeConfig');
export const readNativeConfiguration = createNativeConfigReader(module);

export const nativeApplicationId = module?.applicationId ?? null;

export function nativeSyncDiagnosticSink() {
  if (process.env.EXPO_PUBLIC_SYNC_DIAGNOSTICS !== 'true' || nativeApplicationId !== 'com.aihealth.mvp'
    || !module?.emitSyncDiagnostic || !module.isSyncDiagnosticAvailable?.()) return undefined;
  return (lines: string[]) => module.emitSyncDiagnostic?.(lines);
}
