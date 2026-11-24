/**
 * Wave 1 结构守门测试：界面无法在 node:test 里渲染，这里检查源代码里不能再出现的写法，
 * 防止 F-01、F-02、K4、费用确认、内部版隔离回退。只读源文件。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { initialAppRoute, shouldShowWelcome } from '../src/app/startup.ts';

test('账号模式始终从首页打开，独立运行的新装保留欢迎页', () => {
  const fresh = { planningReadable: true, hasProfile: false, onboardingSeen: false, mealCount: 0, hasKey: false };
  assert.deepEqual(initialAppRoute(fresh, true, false), { name: 'home' });
  assert.deepEqual(initialAppRoute({ ...fresh, hasProfile: true, mealCount: 2 }, true, false), { name: 'home' });
  assert.deepEqual(initialAppRoute(fresh, true, true), { name: 'home' });
  assert.deepEqual(initialAppRoute(fresh, false, false), { name: 'welcome' });
});

const root = join(import.meta.dirname, '..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
}
const sources = [join(root, 'App.tsx'), ...files(join(root, 'src'))].map((p) => ({ path: relative(root, p), text: readFileSync(p, 'utf8') }));
const src = (rel: string) => sources.find((f) => f.path === rel)!.text;
/** 去掉注释，只检查真正会执行的代码 */
const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

test('首次使用：只有真正的新装进 W1；覆盖安装的旧用户不进引导', () => {
  const fresh = { planningReadable: true, hasProfile: false, onboardingSeen: false, mealCount: 0, hasKey: false };
  assert.equal(shouldShowWelcome(fresh), true);
  assert.equal(shouldShowWelcome({ ...fresh, mealCount: 3 }), false, '有餐食的旧用户');
  assert.equal(shouldShowWelcome({ ...fresh, hasKey: true }), false, '存过 Key 的旧用户');
  assert.equal(shouldShowWelcome({ ...fresh, hasProfile: true }), false, '建过档的旧用户');
  assert.equal(shouldShowWelcome({ ...fresh, onboardingSeen: true }), false, '点过「稍后建档」的旧用户');
  assert.equal(shouldShowWelcome({ ...fresh, planningReadable: false }), false, '档案读不出来时不冒险进引导');
});

test('F-01：界面不再用旧的 statusText；「食物已识别」只由 describeMealStatus 产生', () => {
  for (const f of sources) {
    assert.doesNotMatch(code(f.text), /\bstatusText\(/, f.path);
    if (f.path !== 'src/features/meals/mealStatus.ts') assert.doesNotMatch(code(f.text), /食物已识别/, f.path);
  }
});

test('底部轻提示条已移除：没有 Toast / Snackbar / ToastAndroid，也没有新的提示浮层', () => {
  for (const f of sources) assert.doesNotMatch(code(f.text), /toast|snackbar/i, f.path);
  assert.ok(!sources.some(f => /premium\/(toast\.ts|ToastStack\.tsx)$/.test(f.path)), '提示条组件文件已删除');
  // Alert 只用于相册错误（含尺寸过大）和拍照记到今天，不拿它顶替被删的提示条。
  assert.equal((src('src/app/usePhotoCapture.ts').match(/Alert\.alert\(/g) ?? []).length, 3);
});

test('F-02：首页 dock 独立占位，不悬浮在内容上，不靠固定补白', () => {
  const home = src('src/ui/qingshi/QingshiTabs.tsx');
  const dockStyle = /dock:\s*\{[^}]*\}/.exec(home)?.[0] ?? '';
  assert.ok(dockStyle, '找到 dock 样式');
  assert.doesNotMatch(dockStyle, /position:\s*'absolute'/);
  assert.doesNotMatch(home, /\+\s*126/);
  assert.match(src('src/ui/moonlight/Page.tsx'), /footer \? <View style=\{\[s\.footer/, '整页底部动作区在滚动区外面');
});

test('返回栈：只有 App.tsx 注册系统返回键', () => {
  for (const f of sources) if (f.path !== 'App.tsx') assert.doesNotMatch(f.text, /BackHandler\.addEventListener/, f.path);
  assert.equal((src('App.tsx').match(/BackHandler\.addEventListener/g) ?? []).length, 1);
});

test('费用确认和删除确认都用月白确认框，不用系统 Alert', () => {
  const capturePath = 'src/app/usePhotoCapture.ts';
  for (const f of sources.filter(f => f.path !== capturePath)) assert.doesNotMatch(f.text, /Alert\.alert\(/, f.path);
  assert.deepEqual([...src(capturePath).matchAll(/Alert\.alert\('([^']+)', '([^']+)'\)/g)].map(m => [m[1], m[2]]).sort(),
    [['已记录到今天', '拍照餐食按当前时间记录，饮食页已切换到今天。'], ['打开相册失败', '请重试，或从拍照入口记录餐食。'], ['照片尺寸过大', '请选择尺寸较小的照片。']]);
  assert.match(src('src/features/me/AiKeyScreen.tsx'), /同意并测试/);
  assert.match(src('src/features/meals/MealResultScreen.tsx'), /已发给 DeepSeek 的请求仍可能执行并收费/);
});

test('Key：界面不直接保存 Key、不直接启动 key_saved 队列，必须走 keySetup 的确认流程', () => {
  for (const f of sources.filter(f => f.path === 'App.tsx' || /^src\/app\/(screens|overlays)\//.test(f.path))) {
    assert.doesNotMatch(f.text, /keys\.save\(|saveApiKey|'key_saved'/, f.path);
  }
  assert.doesNotMatch(src('src/app/usePhotoCapture.ts'), /keys\.save\(|saveApiKey|'key_saved'/);
  assert.doesNotMatch(src('src/features/me/AiKeyScreen.tsx'), /keys\.save\(|saveApiKey/);
  assert.match(src('src/features/me/AiKeyScreen.tsx'), /confirmKeySetup\(deps, dialog\.input, \{ agreed: true \}\)/);
});

test('内部版隔离：调试功能不再用 __DEV__ 判断，危险操作在执行层再判断', () => {
  // photoTempGate、M2-B accountFlags 和 Web 预览适配是明确要求的开发构建例外；正式构建测试单独验证。
  for (const f of sources) if (!['src/infrastructure/logging/logger.ts', 'src/features/photoTemp/photoTempGate.ts', 'src/config/accountFlags.ts', 'src/infrastructure/persistence/expoSqlite.ts', 'src/infrastructure/secrets/expoSecureStorage.ts', 'src/infrastructure/photos/expoFileOps.ts'].includes(f.path)) assert.doesNotMatch(f.text, /__DEV__/, f.path);
  const internal = src('src/features/internal/InternalDiagnosticsScreen.tsx');
  assert.equal((internal.match(/runInternalOnly\(isInternalBuild\(\)/g) ?? []).length, 2, '删除照片文件、并发提交两处');
  assert.match(src('src/app/screens/AppRouter.tsx'), /case 'internal':\n\s+screen = isInternalBuild\(\)/);
});

test('普通新增不请求拍摄时间 EXIF、增量迁移含授权与描述字段、产品里没有示例数据和占位符', () => {
  assert.doesNotMatch(src('src/app/usePhotoCapture.ts'), /exif: true/);
  const migrations = src('src/infrastructure/persistence/migrations.ts');
  assert.equal((migrations.match(/version: \d+/g) ?? []).length, 14, '迁移追加至 v14');
  for (const f of sources) {
    assert.doesNotMatch(code(f.text), /示例数据|〔|〕/, f.path);
    assert.doesNotMatch(code(f.text), /今日日报|趋势页|记录体重|改份量/, `${f.path}：没上线的功能没有入口文案`);
  }
});

test('体重趋势预览已移除：没有路由、入口和合成体重数据', () => {
  assert.doesNotMatch(src('App.tsx'), /weightTrend|WeightTrend|previewFeatures/);
  assert.doesNotMatch(src('src/app/screens/AppRouter.tsx'), /weightTrend|WeightTrend|previewFeatures/);
  assert.doesNotMatch(src('src/app/navigation/stack.ts'), /weightTrend/);
  for (const f of sources) assert.doesNotMatch(f.text, /mockWeightData|onWeightTrend/, f.path);
});
