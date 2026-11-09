const { readAndroidBuildProfile } = require('./plugins/androidBuildProfile.cjs');
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
// Official resolver aliases keep isolated test code out of every non-test bundle.
const { profile, singleRequest, nativeTest: isolated } = readAndroidBuildProfile(process.env);
if (singleRequest && profile !== 'single-request') throw new Error('Bundle single-request only through its EAS build profile');
// 内部诊断只认 EXPO_PUBLIC_INTERNAL_BUILD：development 构建 internal=true isolated=false，
// 用 isolated 判定会把内部版的诊断能力一起删掉。这里与 Babel 内联的是同一个变量。
const internalEnabled = process.env.EXPO_PUBLIC_INTERNAL_BUILD === 'true';
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (!isolated) {
    if (moduleName.endsWith('/transportGate.ts')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/infrastructure/deepseek/productionTransportGate.ts') };
    if (moduleName.endsWith('/nativeTest/NativeTestScreen.tsx')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/features/nativeTestDisabled.tsx') };
  }
  if (!internalEnabled && moduleName.endsWith('/internal/InternalDiagnosticsScreen.tsx')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/features/internalDisabled.tsx') };
  // C2-3-2b.2 原型页只在开发构建显式开启时保留；其余构建（含 preview / native-test）替换为空桩。
  const photoTempEnabled = process.env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE === 'true' &&
    process.env.EAS_BUILD_PROFILE !== 'preview' && process.env.EAS_BUILD_PROFILE !== 'native-test';
  if (!photoTempEnabled && moduleName.endsWith('/photoTemp/PhotoTempPrototypeScreen.tsx')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/features/photoTemp/photoTempDisabled.tsx') };
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
