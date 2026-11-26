const { readAndroidBuildProfile } = require('./plugins/androidBuildProfile.cjs');
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
// expo-sqlite's web implementation loads a wa-sqlite WebAssembly module in a worker.
if (!config.resolver.assetExts.includes('wasm')) config.resolver.assetExts.push('wasm');
// SQLite's worker uses SharedArrayBuffer, which requires a cross-origin isolated page.
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  middleware(req, res, next);
};
// 模块在第一次用到时才求值：食谱库（约 600 KB 数据）推迟到进入食谱页或首次 AI 提问，不在冷启动时解析。
const defaultTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (...args) => {
  const options = await defaultTransformOptions(...args);
  return { ...options, transform: { ...options.transform, inlineRequires: true } };
};
// Official resolver aliases keep isolated test code out of every non-test bundle.
const { profile, singleRequest, managedGateway, nativeTest: isolated } = readAndroidBuildProfile(process.env);
if (singleRequest && profile !== 'single-request') throw new Error('Bundle single-request only through its EAS build profile');
// 内部诊断只认 EXPO_PUBLIC_INTERNAL_BUILD：development 构建 internal=true isolated=false，
// 用 isolated 判定会把内部版的诊断能力一起删掉。这里与 Babel 内联的是同一个变量。
const explicitDevelopment = profile === 'development' || process.env.APP_VARIANT === 'development';
const devRuntime = explicitDevelopment || (!profile && !process.env.APP_VARIANT && process.env.NODE_ENV !== 'production');
const internalEnabled = devRuntime && process.env.EXPO_PUBLIC_INTERNAL_BUILD === 'true';
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (managedGateway && /\/(recipeData|recipeCovers)\.generated\.ts$/.test(moduleName)) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'src/config/remoteRecipeAssets.ts') };
  }
  if (!devRuntime && moduleName.endsWith('/accounts/mock.ts')) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'src/application/accounts/productionMock.ts') };
  }
  if (!isolated) {
    if (moduleName.endsWith('/transportGate.ts')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/infrastructure/deepseek/productionTransportGate.ts') };
    if (moduleName.endsWith('/nativeTest/NativeTestScreen.tsx')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/features/nativeTestDisabled.tsx') };
  }
  if (!internalEnabled && moduleName.endsWith('/internal/InternalDiagnosticsScreen.tsx')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/features/internalDisabled.tsx') };
  // C2-3-2b.2 原型页只在开发构建显式开启时保留；其余构建（含 preview / native-test）替换为空桩。
  const photoTempEnabled = devRuntime && process.env.EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE === 'true';
  if (!photoTempEnabled && moduleName.endsWith('/photoTemp/PhotoTempPrototypeScreen.tsx')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/features/photoTemp/photoTempDisabled.tsx') };
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
