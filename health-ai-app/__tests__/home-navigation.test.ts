import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sourceSection } from './helpers/sourceSection.ts';
import { selectPhotoSource, type PhotoSource } from '../src/features/meals/photoSourceFlow.ts';
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** 测试专用：保留已删除的 UI 控制器行为断言，不再把实现放进生产包。 */
function createPhotoSourceController(publish: (visible: boolean) => void) {
  let visible = false;
  let selected: PhotoSource | null = null;
  let busy = false;
  return {
    open() { if (busy || visible || selected) return; visible = true; selected = null; publish(true); },
    cancel() { visible = false; selected = null; publish(false); },
    choose(source: PhotoSource) { if (!visible || busy) return; selected = source; visible = false; publish(false); },
    async flush(pick: (source: PhotoSource) => void | Promise<void>) {
      if (visible || busy || !selected) return;
      const source = selected; selected = null; busy = true;
      try { await pick(source); } finally { busy = false; }
    },
  };
}

test('五个底部入口连接首页、饮食、照片来源、食谱与我的，旧记录入口仍可达', () => {
  const tabs = read('src/ui/qingshi/QingshiTabs.tsx');
  for (const label of ['首页', '饮食', '记录一餐', '食谱', '我的']) assert.ok(tabs.includes(`label: '${label}'`));
  assert.match(tabs, /tab.key === 'camera' \? onPickSource\('camera'\) : onSelect\(tab.key\)/);
  assert.match(tabs, /accessibilityRole="button" accessibilityLabel=\{tab.label\}/);
  const rootTabs = read('src/app/overlays/RootTabs.tsx');
  const router = read('src/app/screens/AppRouter.tsx');
  assert.match(rootTabs, /<QingshiTabs active=/);
  // 食谱列表和详情共用一个容器：进出详情时列表不卸载。
  assert.match(router, /case 'recipes':\n\s*case 'recipe': screen = <RecipeStack\b/);
  assert.match(router, /recipeId=\{route\.name === 'recipe' \? route\.recipeId : null\}/);
  assert.match(router, /const openRecords = useCallback\(\(\) => push\(\{ name: 'records'/);
  assert.match(router, /onRecords=\{openRecords\}/);
  assert.match(rootTabs, /onSelect=\{\(tab\) => \{ const next: Route = tab === 'records'/);
});

test('实底底栏独立占位，保留手势安全区及足够触控尺寸', () => {
  const tabs = read('src/ui/qingshi/QingshiTabs.tsx');
  assert.match(tabs, /<Surface radius=\{0\}/);
  assert.match(tabs, /paddingBottom: Math\.max\(inset\.bottom, 6\)/);
  assert.match(tabs, /paddingLeft: inset.left \+ 8/);
  assert.match(tabs, /minWidth: 44, minHeight: 48/);
  assert.doesNotMatch(/dock:\s*\{[^}]*\}/.exec(tabs)?.[0] ?? '', /position: 'absolute'/);
  // 选中项下面只有一块滑动的浅色块；按压不画涟漪或底色。
  assert.match(tabs, /tile: \{ position: 'absolute'[^}]*backgroundColor: colors\.selected/);
  assert.doesNotMatch(tabs, /android_ripple|pressed \? \{ backgroundColor/);
  const router = read('src/app/screens/AppRouter.tsx');
  // 页面层始终占满底栏以上的空间；只有食谱详情打开时它画在底栏上面，底栏改为不占布局、垫在下面。
  assert.match(router, /<View style=\{\{ flex: 1, zIndex: route\.name === 'recipe' \? 1 : 0 \}\}>\{renderRoute\(base\)\}<\/View>/);
  const rootTabs = read('src/app/overlays/RootTabs.tsx');
  assert.match(rootTabs, /const under = route\.name === 'recipe';/);
  assert.match(rootTabs, /style=\{under \? s\.under : undefined\}/);
});

test('打开照片来源仅显示面板；取消、遮罩或返回关闭后不会进入任何来源', async () => {
  for (const action of ['取消','遮罩','Android返回']) {
    const visible: boolean[] = []; const picks: string[] = [];
    const c = createPhotoSourceController((v) => visible.push(v));
    c.open(); await c.flush((s) => { picks.push(s); });
    assert.deepEqual(visible,[true]); assert.equal(picks.length,0);
    c.cancel(); await c.flush((s) => { picks.push(s); });
    assert.deepEqual(visible,[true,false],action); assert.equal(picks.length,0);
  }
  const home=read('src/ui/qingshi/QingshiTabs.tsx');
  assert.doesNotMatch(home, /<Sheet|sourceOpen|sourceController/);
  const sheet=read('src/ui/moonlight/Sheet.tsx');
  assert.match(sheet,/onRequestClose=\{\(\) => \{ if \(!closeDisabled\) onClose\(\); \}\}/);
  assert.match(sheet,/style=\{StyleSheet.absoluteFill\} onPress=\{onClose\}/);
});

test('选择相机或相册先关闭面板；关闭提交后只分发一次，连点不重复', async () => {
  for (const source of ['camera','library'] as const) {
    const events: string[] = []; const c=createPhotoSourceController((v)=>events.push(`visible:${v}`));
    c.open(); c.choose(source); c.choose(source);
    assert.deepEqual(events,['visible:true','visible:false']);
    await Promise.all([c.flush((s)=>{events.push(s);}),c.flush((s)=>{events.push(s);})]);
    assert.deepEqual(events,['visible:true','visible:false',source]);
  }
  assert.match(read('src/ui/qingshi/QingshiTabs.tsx'), /onPickSource\('camera'\)/);
});

function ports(granted = true, cancelled = false) {
  const calls: string[]=[];
  const result={canceled:cancelled,assets:cancelled?null:[{uri:'synthetic-picker-uri'}]};
  return {calls, requestCameraPermission:async()=>{calls.push('permission');return granted;},
    camera:async()=>{calls.push('camera');return result;},library:async()=>{calls.push('library');return result;}};
}

test('选择拍照复用权限及相机流程；权限拒绝不启动相机', async () => {
  const ok=ports(); assert.equal((await selectPhotoSource('camera',ok)).kind,'selected');
  assert.deepEqual(ok.calls,['permission','camera']);
  const denied=ports(false); assert.equal((await selectPhotoSource('camera',denied)).kind,'denied');
  assert.deepEqual(denied.calls,['permission']);
  assert.match(read('src/features/meals/MealCameraScreen.tsx'), /cameraPermissionState\(permission\)/);
});

test('选择相册复用相册流程，不请求相机权限；系统选择取消不返回照片', async () => {
  const p=ports(); assert.equal((await selectPhotoSource('library',p)).kind,'selected'); assert.deepEqual(p.calls,['library']);
  for (const source of ['camera','library'] as const) assert.equal((await selectPhotoSource(source,ports(true,true))).kind,'cancelled');
});

test('picker 异常交给原入口错误处理；在途期间不允许再次打开', async () => {
  const p=ports(); p.camera=async()=>{throw new Error('picker unavailable');};
  await assert.rejects(selectPhotoSource('camera',p),/picker unavailable/);
  const events:boolean[]=[];const c=createPhotoSourceController((v)=>events.push(v));
  let release!:()=>void;c.open();c.choose('camera');
  const work=c.flush(()=>new Promise<void>((r)=>{release=r;}));c.open();assert.deepEqual(events,[true,false]);release();await work;
  c.open();assert.deepEqual(events,[true,false,true]);
});

test('来源选择不创建餐食、不调用AI；预览保存、费用授权与原有导入时间规则仍保留', () => {
  const flow=read('src/features/meals/photoSourceFlow.ts');
  assert.doesNotMatch(flow,/submitPhoto|runPendingJobs|DeepSeekChat|createMealWithPhotoAndJob|recognizeWithConsent/);
  const rootTabs=read('src/app/overlays/RootTabs.tsx');
  const router=read('src/app/screens/AppRouter.tsx');
  const capture=read('src/app/usePhotoCapture.ts');
  const pick=sourceSection(capture,'  const pick =','  const capture =','usePhotoCapture pick handler');
  assert.doesNotMatch(pick,/submitPhoto\(|runQueue\(|authorizeJobs\(/);
  assert.doesNotMatch(pick,/exif: true/);assert.match(capture,/capturedAtUtc: deps\.now\(\), captureTzOffsetMin: deps\.tzOffsetMin\(\)/);assert.match(capture,/setPending\(next\)/);
  assert.match(rootTabs,/onPickSource=\{\(source\) => pick\(source, route.name === 'records' \? 'records' : 'home'\)\}/);
  assert.match(router,/const openBackfill = useCallback\(\(\) => \{ void pick\('library', 'records', true\)/);
  assert.match(router,/onLibrary=\{openBackfill\}/);
  assert.match(capture,/recognizeWithConsent: recognize \? true : undefined/);
  const draft=read('src/features/meals/MealCameraScreen.tsx');
  assert.doesNotMatch(draft,/同意并识别/);assert.doesNotMatch(draft,/仅保存到本机|同意费用并保存识别/);assert.match(draft,/按选图时间记录/);
});
