/** Production has no isolated test page or synthetic task implementation. */
// 由 metro.config.js 别名注入，勿删：生产打包时用它替换 nativeTest/NativeTestScreen.tsx，测试页不进正式包。
export function NativeTestScreen() { return null; }
