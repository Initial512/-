import { nativeApplicationId } from '../../modules/native-config/index.ts';

export function isNativeTestBuild(): boolean {
  return nativeApplicationId === 'com.aihealth.mvp.nativeconfigtest';
}
