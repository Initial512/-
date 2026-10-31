import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homeDockSlots, WAVE1_FEATURES } from '../src/app/featureFlags.ts';
import { createPhotoSourceController, selectPhotoSource } from '../src/features/meals/photoSourceFlow.ts';
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('CR-HOME-NAV-01：首页恰好记录、照片来源、我的三个入口，右上角无我的', () => {
  assert.deepEqual(homeDockSlots(WAVE1_FEATURES), ['records','camera','me']);
  const home = read('src/features/dashboard/MoonlightHome.tsx');
  const dock = home.slice(home.indexOf('const dockButton'), home.indexOf('  return <MoonlightScene>'));
  assert.equal((dock.match(/<GlassIconButton /g) ?? []).length, 3);
  assert.match(dock,/icon="records"[^\n]*onPress=\{onRecords\}/);
  assert.match(dock,/icon="person"[^\n]*onPress=\{onMe\}/);
  assert.match(dock,/icon="camera"[^\n]*sourceController\.open\(\)/);
  const header = home.slice(home.indexOf('<View style={s.header}>'),home.indexOf('<Text accessibilityRole="header"'));
  assert.doesNotMatch(header,/GlassIconButton|person|onMe/);
  const app = read('App.tsx');
  assert.match(app,/onRecords=\{\(\) => push\(\{ name: 'records'/);
  assert.match(app,/onMe=\{\(\) => push\(\{ name: 'me'/);
});

test('底部独立占位无胶囊背景；空白区域不截触控，保留手势安全区及圆形48dp以上按钮', () => {
  const home = read('src/features/dashboard/MoonlightHome.tsx');
  const style = /dock: \{[^}]*\}/.exec(home)![0];
  assert.doesNotMatch(style,/backgroundColor|borderWidth|borderRadius|position/);
  assert.match(home, /pointerEvents="box-none" style=\{\[s\.dockArea/);
  assert.match(home, /pointerEvents="box-none" style=\{\[s\.dock,/);
  assert.match(home,/paddingBottom: inset.bottom \+ 16/);
  assert.ok(home.indexOf('</ScrollView>') < home.indexOf('s.dockArea'));
  const buttons = read('src/ui/moonlight/Glass.tsx');
  assert.match(buttons,/const size = large \? 80 : 56/);
  assert.match(buttons,/borderRadius: size \/ 2/);
  assert.match(buttons,/accessibilityLabel=\{label\}/);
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
  const home=read('src/features/dashboard/MoonlightHome.tsx');
  assert.match(home, /<Sheet visible=\{sourceOpen\}[^\n]*onClose=\{\(\) => sourceController.cancel\(\)\}/);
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
  assert.match(read('src/features/dashboard/MoonlightHome.tsx'), /useEffect\(\(\) => \{ if \(!sourceOpen\) void sourceController.flush\(onPickSource\)/);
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
  assert.match(read('App.tsx'), /result.kind === 'denied'\) \{ setPermissionDenied\(true\); return; \}/);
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
  const app=read('App.tsx');const pick=app.slice(app.indexOf('  const pick ='),app.indexOf('  const save ='));
  assert.doesNotMatch(pick,/submitPhoto\(|runQueue\(|authorizeJobs\(/);
  assert.match(pick,/exif: false/);assert.match(pick,/capturedAtUtc: null/);assert.match(pick,/setPending\(/);
  assert.match(app,/onPickSource=\{\(source\) => pick\(source, 'home'\)\}/);
  assert.match(app,/onLibrary=\{\(\) => \{ void pick\('library', 'records'\)/);
  assert.match(app,/recognizeWithConsent: recognize \? true : undefined/);
  const draft=read('src/features/meals/PhotoDraftSheet.tsx');
  assert.match(draft,/仅保存到本机/);assert.match(draft,/同意费用并保存识别/);assert.match(draft,/可能是导入时间/);
});
