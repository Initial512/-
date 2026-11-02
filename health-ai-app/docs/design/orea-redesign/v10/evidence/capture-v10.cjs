const {chromium}=require('/Applications/ChatGPT.app/Contents/Resources/cua_node/lib/node_modules/playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const out=process.argv[2];fs.mkdirSync(out,{recursive:true});
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const p=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});const errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));
const settle=async()=>{await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(1000)};
const shot=async name=>{await settle();await p.waitForTimeout(2500);await p.screenshot({path:out+'/'+name+'.png'})};
const post=async body=>{const r=await fetch('http://127.0.0.1:8091',{method:'POST',body:JSON.stringify(body)});const d=await r.json();assert.ok(r.ok,JSON.stringify(d));return d};
const tab=async n=>{await p.getByRole('tab',{name:new RegExp('第'+n+'步，')}).click();await settle();assert.equal(await p.getByLabel(`第 ${n} 步，共 5 步`,{exact:true}).count(),1)};
const input=label=>p.getByRole('textbox',{name:label,exact:true});
const slider=label=>p.getByRole('slider',{name:label+'刻度尺',exact:true});
async function state(label,filled){const result=await slider(label).evaluate(s=>{const parent=s.parentElement;return {opacity:getComputedStyle(parent).opacity,pointer:[...parent.querySelectorAll('div')].some(e=>e.style.width==='3px'&&e.style.height==='36px'),value:s.getAttribute('aria-valuetext')}});assert.equal(result.opacity,filled?'1':'0.35');assert.equal(result.pointer,filled);checks.push({label,filled,...result});}
async function align(label,unit,step,min){const result=await slider(label).evaluate((s,{label,unit,step,min})=>{const r=s.getBoundingClientRect();const labels=[...s.querySelectorAll('svg text')].map(t=>{const a=t.getBoundingClientRect();return {value:Number(t.textContent),center:a.x+a.width/2,left:a.x-r.x,right:a.right-r.x}});const shown=Number(document.querySelector(`[aria-label="${label}（${unit}）"]`).value);const t=labels.reduce((a,b)=>Math.abs(a.center-r.x-r.width/2)<Math.abs(b.center-r.x-r.width/2)?a:b);return {shown,pointer:t.value+(r.x+r.width/2-t.center)/12*step,labels,width:r.width,scroll:s.scrollLeft,expected:(shown-min)/step*12}},{label,unit,step,min});assert.ok(Math.abs(result.pointer-result.shown)<step/2,JSON.stringify(result));for(const t of result.labels)assert.ok(t.left>=-.1&&t.right<=result.width+.1);checks.push({align:label,...result});}
await post({method:'reset'});await p.goto('http://localhost:8089/?screen=onboarding',{waitUntil:'networkidle',timeout:120000});await settle();
await p.getByRole('radio',{name:'男性公式参数',exact:true}).click();assert.equal(await p.getByRole('tab').count(),5);
await tab(2);assert.equal(await input('年龄（岁）').inputValue(),'');await state('年龄',false);await shot('01-age-empty');
await slider('年龄').click();await settle();assert.equal(await input('年龄（岁）').inputValue(),'30');await state('年龄',true);await align('年龄','岁',1,1);
await input('年龄（岁）').fill('30.5');await input('年龄（岁）').blur();assert.equal(await input('年龄（岁）').inputValue(),'30.5');
await tab(5);await p.getByRole('button',{name:'仅保存档案，不改变目标',exact:true}).click();await settle();assert.ok((await p.locator('body').innerText()).includes('年龄需为 1–120 的整数'));assert.equal(await p.getByRole('heading',{name:'你的年龄是？',exact:true}).count(),1);
for(const n of ['1','120','30']){await input('年龄（岁）').fill(n);await input('年龄（岁）').blur();await settle();await align('年龄','岁',1,1);}
await tab(1);await p.getByRole('button',{name:'继续',exact:true}).click();await settle();await shot('02-age-filled');
await tab(3);await state('身高',false);await state('体重',false);await shot('03-body-empty');
for(const removed of ['先确认身体指标','查看适用范围','BMI','实际测量体脂率'])assert.ok(!(await p.locator('body').innerText()).includes(removed));
await slider('身高').click();await settle();assert.equal(await input('身高（cm）').inputValue(),'170');await state('身高',true);
await slider('体重').hover();await p.mouse.wheel(36,0);await settle();await state('体重',true);assert.equal(await input('体重（kg）').inputValue(),'71.5');
for(const [h,w] of [['100','25'],['250','350'],['172','64']]){await input('身高（cm）').fill(h);await input('身高（cm）').blur();await input('体重（kg）').fill(w);await input('体重（kg）').blur();await settle();await align('身高','cm',1,100);await align('体重','kg',.5,25);}
await shot('04-body-filled');
for(const width of [360,768,390]){await p.setViewportSize({width,height:844});await settle();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await align('身高','cm',1,100);await align('体重','kg',.5,25);}
await input('体重（kg）').fill('');await input('体重（kg）').blur();await state('体重',false);await tab(2);await input('年龄（岁）').fill('');await input('年龄（岁）').blur();await state('年龄',false);
await tab(5);await p.getByRole('button',{name:'仅保存档案，不改变目标',exact:true}).click();await p.getByRole('button',{name:'计算新的参考目标',exact:true}).waitFor();
let row=await post({method:'getFirstAsync',sql:'SELECT * FROM health_profiles ORDER BY revision DESC LIMIT 1'});assert.equal(JSON.parse(row.input_json).age,null);assert.equal(JSON.parse(row.input_json).weightKg,null);assert.equal(JSON.parse(row.input_json).healthScope,'general');checks.push({emptyStored:JSON.parse(row.input_json)});
await p.getByRole('button',{name:/年龄，.*编辑相关资料/}).click();await input('年龄（岁）').fill('30');await input('年龄（岁）').blur();await tab(3);await input('体重（kg）').fill('64');await input('体重（kg）').blur();
await tab(4);await p.getByRole('radio',{name:'每周 1–2 次',exact:true}).click();await p.getByRole('radio',{name:'经常走动',exact:true}).click();await tab(5);
await p.getByRole('button',{name:'保存并预览参考目标',exact:true}).click();await p.getByRole('button',{name:'确认并启用这份目标',exact:true}).waitFor({timeout:30000});checks.push({layout:await p.evaluate(()=>({height:innerHeight,doc:document.documentElement.scrollHeight,buttons:[...document.querySelectorAll('[role=button]')].map(e=>({text:e.getAttribute('aria-label'),y:e.getBoundingClientRect().y,bottom:e.getBoundingClientRect().bottom}))}))});const confirmBounds=await p.getByRole('button',{name:'确认并启用这份目标',exact:true}).boundingBox();assert.ok(confirmBounds.y+confirmBounds.height<=844);await shot('05-confirm');
row=await post({method:'getFirstAsync',sql:'SELECT * FROM health_profiles ORDER BY revision DESC LIMIT 1'});const stored=JSON.parse(row.input_json);assert.equal(stored.age,30);assert.equal(stored.healthScope,'general');const extra=await post({method:'getFirstAsync',sql:"SELECT value FROM app_settings WHERE key='health_profile_details_v1'"});const details=JSON.parse(extra.value);assert.equal(details.details.birthDate,null);assert.equal(details.details.measuredBodyFatPercent,null);assert.ok(details.ageAsOfDate);
assert.equal(await post({method:'getFirstAsync',sql:'SELECT * FROM nutrition_plans WHERE confirmed_at IS NOT NULL'}),null);
checks.push({stored,details,confirmedBeforeClick:false});await p.getByRole('button',{name:'确认并启用这份目标',exact:true}).click();await p.getByRole('heading',{name:'今天',exact:true}).waitFor({timeout:30000});assert.ok((await post({method:'getFirstAsync',sql:'SELECT * FROM nutrition_plans WHERE confirmed_at IS NOT NULL'})).confirmed_at);
assert.deepEqual(errors,[]);fs.writeFileSync(out+'/checks.json',JSON.stringify({viewport:'390×844 DSF2，附360/768宽度检查',checks,errors},null,2));await browser.close();process.stdout.write('v10 截图和交互检查通过\n');
})().catch(e=>{process.stderr.write(String(e.stack ?? e)+'\n');process.exit(1)});
