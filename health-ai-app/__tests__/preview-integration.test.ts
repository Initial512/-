import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
test('正式 Preview resolver 排除隔离测试实现，保留其他原生依赖解析',()=>{
  const before = process.env.EAS_BUILD_PROFILE; const variant = process.env.APP_VARIANT;
  try {
    process.env.EAS_BUILD_PROFILE='preview';delete process.env.APP_VARIANT;
    const config=require('../metro.config.js');
    const context={resolveRequest:(_:unknown,name:string)=>({type:'normal',name})};
    const resolve=config.resolver.resolveRequest;
    assert.match(resolve(context,'./transportGate.ts','android').filePath,/productionTransportGate\.ts$/);
    assert.match(resolve(context,'./src/features/nativeTest/NativeTestScreen.tsx','android').filePath,/nativeTestDisabled\.tsx$/);
    assert.match(resolve(context,'../../application/accounts/mock.ts','android').filePath,/productionMock\.ts$/);
    assert.equal(Object.hasOwn(require('../package.json').dependencies, '@react-native-community/datetimepicker'), false);
    assert.equal(require('../app.json').expo.plugins.includes('@react-native-community/datetimepicker'), false);
    assert.equal(resolve(context,'./modules/native-config','android').type,'normal');
  } finally {
    if(before===undefined)delete process.env.EAS_BUILD_PROFILE;else process.env.EAS_BUILD_PROFILE=before;
    if(variant===undefined)delete process.env.APP_VARIANT;else process.env.APP_VARIANT=variant;
  }
});
test('正式 transport 未知身份及隔离身份拒绝请求，正式身份仅使用 Mock 注入验证',()=>{
  for(const identity of [null,'com.aihealth.mvp.nativeconfigtest','com.aihealth.mvp']){
    execFileSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','--input-type=module','-e',`
      import assert from 'node:assert/strict';
      import {initializeDeepSeekTransport,selectDeepSeekTransport,isNativeTestBuild} from './src/infrastructure/deepseek/productionTransportGate.ts';
      globalThis.fetch=()=>{throw Error('real network forbidden');};
      const identity=${JSON.stringify(identity)};
      assert.equal(selectDeepSeekTransport(),null);
      initializeDeepSeekTransport(identity);assert.equal(isNativeTestBuild(),false);
      let calls=0;const mock=async()=>{calls++;return {status:200,text:async()=>''};};
      const selected=selectDeepSeekTransport(mock);
      if(identity==='com.aihealth.mvp'){assert.equal(selected,mock);await selected('synthetic',{});assert.equal(calls,1);}
      else{assert.equal(selected,null);assert.equal(calls,0);}
      initializeDeepSeekTransport('com.aihealth.mvp');
      if(identity!=='com.aihealth.mvp')assert.equal(selectDeepSeekTransport(mock),null);
    `],{cwd:new URL('..',import.meta.url),stdio:'pipe'});
  }
});

test('正式 Preview 配置拒绝混用隔离 APP_VARIANT',()=>{
  const profile=process.env.EAS_BUILD_PROFILE;const variant=process.env.APP_VARIANT;
  const file=require.resolve('../app.config.cjs');delete require.cache[file];
  try {
    process.env.EAS_BUILD_PROFILE='preview';process.env.APP_VARIANT='native-test';
    const configure = require('../app.config.cjs');
    assert.throws(() => configure({ config: require('../app.json').expo }), /Preview cannot use an isolated/);
  } finally {
    delete require.cache[file];
    if(profile===undefined)delete process.env.EAS_BUILD_PROFILE;else process.env.EAS_BUILD_PROFILE=profile;
    if(variant===undefined)delete process.env.APP_VARIANT;else process.env.APP_VARIANT=variant;
  }
});

test('内部诊断屏：非内部构建换成空桩，内部构建保留真实现',()=>{
  const file=require.resolve('../metro.config.js');
  const prior=process.env.EXPO_PUBLIC_INTERNAL_BUILD;
  const context={resolveRequest:(_:unknown,name:string)=>({type:'normal',name})};
  const resolveWith=(env?:string)=>{
    delete require.cache[file];
    if(env===undefined)delete process.env.EXPO_PUBLIC_INTERNAL_BUILD;else process.env.EXPO_PUBLIC_INTERNAL_BUILD=env;
    const config=require('../metro.config.js');
    return config.resolver.resolveRequest(context,'./src/features/internal/InternalDiagnosticsScreen.tsx','android');
  };
  try {
    assert.match(resolveWith(undefined).filePath,/internalDisabled\.tsx$/,'未设变量按正式版处理');
    assert.match(resolveWith('false').filePath,/internalDisabled\.tsx$/,'EAS preview 写 "false"');
    assert.match(resolveWith('TRUE').filePath,/internalDisabled\.tsx$/,'只有严格 "true" 才保留');
    assert.equal(resolveWith('true').type,'normal','development 内部版保留真实现');
    assert.match(require('../metro.config.js').resolver.resolveRequest(context,'./src/features/nativeTest/NativeTestScreen.tsx','android').filePath,/nativeTestDisabled\.tsx$/,'本次改动不影响 native-test 隔离');
  } finally {
    delete require.cache[file];
    if(prior===undefined)delete process.env.EXPO_PUBLIC_INTERNAL_BUILD;else process.env.EXPO_PUBLIC_INTERNAL_BUILD=prior;
  }
});
