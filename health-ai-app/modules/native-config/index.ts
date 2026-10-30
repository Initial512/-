import { requireOptionalNativeModule } from 'expo-modules-core';
import { createNativeConfigReader } from '../../src/infrastructure/config/nativeConfig.ts';
// A missing module (including Expo Go / old APK) must not fall back to Dimensions.
const module = requireOptionalNativeModule<{ applicationId?: string; getSnapshot(requestId: string): Promise<unknown> }>('NativeConfig');
export const readNativeConfiguration = createNativeConfigReader(module);

export const nativeApplicationId = module?.applicationId ?? null;
