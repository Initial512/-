/* global __dirname */
const {chromium}=require('/Applications/ChatGPT.app/Contents/Resources/cua_node/lib/node_modules/playwright');
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const out=path.resolve(__dirname,'../screenshots');
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
const p=await context.newPage(),errors=[],checks=[];
p.on('pageerror',e=>errors.push(e.message));
const load=async(screen,variant='empty')=>{await p.goto(`http://localhost:8089/?screen=${screen}&variant=${variant}`,{waitUntil:'networkidle',timeout:120000});await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(1000);};
const shot=async(name)=>{await p.waitForTimeout(600);await p.screenshot({path:path.join(out,name+'.png')});checks.push({name,horizontalOverflow:await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth)});};
await load('settings');assert.equal(await p.getByText('减少透明效果',{exact:false}).count(),0);assert.equal(await p.getByText('显示',{exact:true}).count(),0);await shot('01-me');
await load('home');assert.equal(await p.getByText('AI 未设置',{exact:false}).count(),0);await shot('02-home');
await p.getByRole('button',{name:'记录一餐',exact:true}).click();await p.getByText('让这一餐，留在记录里').waitFor();assert.equal(await p.getByRole('heading',{name:'记录这一餐',exact:true}).count(),0);await shot('03-camera-permission');
await load('frozen');await p.getByText('识别中',{exact:true}).waitFor();await shot('04-camera-recognizing');
await load('nokey');await p.getByText('照片已存好',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'去设置',exact:true}).count(),1);assert.equal(await p.getByRole('button',{name:'先存下来',exact:true}).count(),1);const surface=await p.getByRole('heading',{name:'照片已存好'}).evaluate(e=>{let v=e.parentElement.parentElement;return {background:getComputedStyle(v).backgroundColor,radius:getComputedStyle(v).borderRadius}});assert.equal(surface.background,'rgb(255, 255, 255)');assert.equal(surface.radius,'24px');checks.push({noKeySurface:surface});await shot('05-no-key');
for(const [screen,name] of [['result','06-result'],['detail','07-detail']]){
 await load(screen);await p.getByText('680',{exact:true}).waitFor();assert.ok((await p.locator('body').innerText()).includes('42.6 g'));assert.equal(await p.getByText('香煎三文鱼',{exact:true}).count(),1);await shot(name);
 await p.getByTestId('result-action').scrollIntoViewIfNeeded();await shot(name+'-foods-action');
 await p.getByRole('button',{name:'餐食更多操作',exact:true}).click();await p.getByText('餐食操作',{exact:true}).waitFor();assert.equal(await p.getByText('重新读取',{exact:true}).count(),1);await p.getByRole('button',{name:'关闭餐食操作',exact:true}).last().click();
}
await load('records');await p.getByText('这一天还没有记录',{exact:true}).waitFor();const empty=await p.getByText('这一天还没有记录',{exact:true}).evaluate(e=>({background:getComputedStyle(e.parentElement).backgroundColor,opacity:getComputedStyle(e.parentElement).opacity}));assert.equal(empty.background,'rgb(255, 255, 255)');assert.equal(empty.opacity,'1');checks.push({empty});await shot('08-diet-empty');
await load('records','calendar');await p.getByRole('button',{name:'选择日期',exact:true}).click();await p.getByRole('heading',{name:'选择日期',exact:true}).waitFor();assert.equal(await p.getByText('有圆点的日子',{exact:false}).count(),0);assert.equal(await p.getByRole('button',{name:'下个月',exact:true}).isDisabled(),true);const future=p.getByRole('button',{name:/11月3日/}).first();assert.equal(await future.isDisabled(),true);await shot('09-date-picker');
await p.getByRole('button',{name:/11月1日/}).first().click();assert.equal(await p.getByRole('button',{name:'查看 11月1日',exact:true}).count(),1);await p.getByRole('button',{name:'回到今天',exact:true}).click();assert.equal(await p.getByRole('button',{name:'查看 11月2日',exact:true}).count(),1);assert.equal(await p.getByRole('heading',{name:'选择日期',exact:true}).count(),1);await p.getByRole('button',{name:'查看 11月2日',exact:true}).click();assert.equal(await p.getByRole('heading',{name:'选择日期',exact:true}).count(),0);
for(const width of [360,768,390]){await p.setViewportSize({width,height:844});await load('frozen');assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);checks.push({responsiveCamera:width});}
assert.deepEqual(errors,[]);assert.ok(checks.filter(c=>'horizontalOverflow' in c).every(c=>!c.horizontalOverflow));
fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({viewport:'390×844, DSF2; camera 360/768',checks,errors},null,2));await browser.close();process.stdout.write('v11 screenshots and interaction checks passed\n');
})().catch(e=>{process.stderr.write(e.stack+'\n');process.exit(1)});
