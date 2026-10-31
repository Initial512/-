if (process.env.EAS_BUILD_PROFILE === 'preview' && process.env.APP_VARIANT && process.env.APP_VARIANT !== 'preview') throw new Error('Preview cannot use an isolated APP_VARIANT');
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
// Official resolver aliases keep isolated test code out of every non-test bundle.
const isolated = process.env.EAS_BUILD_PROFILE === 'native-test' || process.env.APP_VARIANT === 'native-test';
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (!isolated) {
    if (moduleName.endsWith('/transportGate.ts')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/infrastructure/deepseek/productionTransportGate.ts') };
    if (moduleName.endsWith('/nativeTest/NativeTestScreen.tsx')) return { type: 'sourceFile', filePath: path.join(__dirname, 'src/features/nativeTestDisabled.tsx') };
  }
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
