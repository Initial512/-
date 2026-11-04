import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ageOn, bodyMetrics, daysInMonth, effectiveProfile, emptyProfileDetails, validateProfileDetails } from '../src/domain/health/profileDetails.ts';
import { assessHealth, emptyHealthInput, type HealthInput } from '../src/domain/health/nutritionPlan.ts';
import { confirmNutritionPlan, loadPlanningState, prepareNutritionPlan, saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { makeEnv } from './helpers/nodeAdapters.ts';
import { MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
const NOW=new Date(2026,9,31,12).getTime();
const INPUT:HealthInput={age:30,heightCm:180,weightKg:80,sex:'male',activity:'moderate',goal:'maintain',healthScope:'general'};
const DETAILS={birthDate:'1996-10-31',exerciseFrequency:'one_two',measuredBodyFatPercent:20} as const;
const read=(p:string)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');

test('生日：闰年、大小月、非法和未来日期，生日当日年龄递增',()=>{
  assert.equal(daysInMonth(2000,2),29);assert.equal(daysInMonth(1900,2),28);assert.equal(daysInMonth(2026,4),30);
  assert.equal(ageOn('1996-10-31','2026-10-30'),29);assert.equal(ageOn('1996-10-31','2026-10-31'),30);
  for(const value of ['2025-02-29','2026-04-31','2026-13-01','2027-01-01','1996-1-1'])assert.equal(ageOn(value,'2026-10-31'),null);
  assert.equal(ageOn('2000-02-29','2025-02-28'),24);assert.equal(ageOn('2000-02-29','2025-03-01'),25);
});
test('BMI：独立kg/m²公式及成人阈值，不将BMI推断成体脂率',()=>{
  const result=bodyMetrics({...INPUT,heightCm:200,weightKg:100});assert.equal(result?.bmi,25);assert.equal(result?.category,'超重');
  for(const [weight,category] of [[73.6,'偏瘦'],[74,'正常'],[95.999,'正常'],[96,'超重'],[111.999,'超重'],[112,'肥胖']] as const)
    assert.equal(bodyMetrics({...INPUT,heightCm:200,weightKg:weight})?.category,category);
  assert.equal(Object.hasOwn(result!,'bodyFatPercent'),false);
});
test('年龄不足、特殊情况、适用性未知、缺失及非有限身体数据不显示BMI结论',()=>{
  for(const change of [{age:18},{age:65},{age:null},{healthScope:'special' as const},{healthScope:'unsure' as const},{heightCm:NaN},{weightKg:null}])
    assert.equal(bodyMetrics({...INPUT,...change}),null);
});
test('不提供生理参数可保存不适用档案，但不产生能量建议',()=>{
  const result=assessHealth({...INPUT,sex:'not_applicable'});assert.equal(result.kind,'unsupported');assert.equal(Object.hasOwn(result,'estimate'),false);
});
test('步间草稿派生不修改原对象，不填写日期时不伪造生日或年龄',()=>{
  const input=emptyHealthInput();const original=JSON.stringify(input);const n={age:'30',heightCm:'180.5',weightKg:'80.2',bodyFat:''};
  assert.equal(effectiveProfile(input,n,'',false,NOW).age,null);
  assert.equal(effectiveProfile(input,n,'',true,NOW).age,30);
  const derived=effectiveProfile(input,n,'1996-10-31',false,NOW);assert.equal(derived.age,30);assert.equal(derived.heightCm,181);
  assert.equal(JSON.stringify(input),original);
});
test('测量体脂率限百分比，不允许NaN；生日与公式年龄必须一致',()=>{
  assert.equal(validateProfileDetails(DETAILS,INPUT,NOW),true);
  for(const value of [NaN,Infinity,-1,101])assert.equal(validateProfileDetails({...DETAILS,measuredBodyFatPercent:value},INPUT,NOW),false);
  assert.equal(validateProfileDetails({...DETAILS,birthDate:'1995-01-01'},INPUT,NOW),false);
});
test('旧版只存年龄：补充资料为空，不推断生日；schema v5增量字段保持兼容',async()=>{
  const env=await makeEnv();try{
    await saveHealthProfile(env.deps.db,INPUT,null,NOW);const state=await loadPlanningState(env.deps.db,NOW);
    assert.equal(state.profile?.input.age,30);assert.deepEqual(state.profile?.details,emptyProfileDetails());
    assert.deepEqual(MIGRATIONS.map(m=>m.version),[1,2,3,4,5,6,7,8]);assert.equal(env.calls.length,0);
  }finally{env.cleanup();}
});
test('新补充资料与档案原子保存、跨读预填；编辑不覆盖确认目标',async()=>{
  const env=await makeEnv();try{
    const p=await saveHealthProfile(env.deps.db,INPUT,null,NOW,DETAILS);
    const draft=await prepareNutritionPlan(env.deps.db,'profile-plan',p.revision,NOW);const old=await confirmNutritionPlan(env.deps.db,draft.id,NOW);
    const changed=await saveHealthProfile(env.deps.db,{...INPUT,weightKg:82},p.revision,NOW+1,DETAILS);
    const state=await loadPlanningState(env.deps.db,NOW+1);assert.deepEqual(state.profile?.details,DETAILS);assert.equal(state.profile?.revision,changed.revision);
    assert.deepEqual({...state.current},old);assert.equal(state.history.length,1);assert.equal(state.draft,null);assert.equal(env.calls.length,0);
  }finally{env.cleanup();}
});
test('补充记录写入失败：整个档案事务回滚',async()=>{
  const env=await makeEnv();try{
    const db=env.deps.db;const broken={...db,transaction:(task:Parameters<typeof db.transaction>[0])=>db.transaction(tx=>task({...tx,
      runAsync:async(sql,params)=>{if(sql.startsWith('INSERT INTO app_settings')&&sql.includes('health_profile_details_v1'))throw Error('fault');return tx.runAsync(sql,params);}}))};
    await assert.rejects(saveHealthProfile(broken,INPUT,null,NOW,DETAILS),/fault/);
    const s=await loadPlanningState(db,NOW);assert.equal(s.profile,null);assert.equal(s.onboardingSeen,false);assert.equal(s.current,null);
  }finally{env.cleanup();}
});
test('相同基础资料、不同补充资料也受版本冲突保护；旧草稿不能确认',async()=>{
  const env=await makeEnv();try{
    const p=await saveHealthProfile(env.deps.db,INPUT,null,NOW,DETAILS);const draft=await prepareNutritionPlan(env.deps.db,'draft',p.revision,NOW);
    await saveHealthProfile(env.deps.db,INPUT,p.revision,NOW+1,{...DETAILS,exerciseFrequency:'five_plus'});
    await assert.rejects(saveHealthProfile(env.deps.db,INPUT,p.revision,NOW+2,DETAILS));
    await assert.rejects(confirmNutritionPlan(env.deps.db,draft.id,NOW+2));
    const s=await loadPlanningState(env.deps.db,NOW+2);assert.equal(s.current,null);
  }finally{env.cleanup();}
});
test('运动次数不直接改变能量活动系数；生日后未重新保存不确认旧年龄草稿',async()=>{
  const env=await makeEnv();try{
    const now=new Date(2026,9,30,12).getTime();const p=await saveHealthProfile(env.deps.db,{...INPUT,age:29},null,now,DETAILS);
    const draft=await prepareNutritionPlan(env.deps.db,'birthday-draft',p.revision,now);
    await assert.rejects(confirmNutritionPlan(env.deps.db,draft.id,NOW));
    await assert.rejects(prepareNutritionPlan(env.deps.db,'after-birthday',p.revision,NOW));
    const unchanged=assessHealth(INPUT);assert.equal(unchanged.kind,'eligible');if(unchanged.kind==='eligible')assert.equal(unchanged.estimate.activityFactor,1.6);
  }finally{env.cleanup();}
});
test('UI接线：五步骤、仅年龄刻度尺、精简身体步骤与原确认API',()=>{
  const wizard=read('src/features/health/ProfileWizardStep.tsx');const screen=read('src/features/health/HealthProfileScreen.tsx');
  for(const title of ['先来认识你','你的年龄是？','了解你的身体','你平时运动多吗？','你的健康目标'])assert.ok(wizard.includes(title));
  assert.match(wizard,/<BodyRuler label="年龄" unit="岁" step=\{1\} min=\{1\} max=\{120\} defaultValue=\{30\} integerOnly/);
  for(const removed of ['DateTimePicker','出生日期','YYYY-MM-DD','改为填写','先确认身体指标','查看适用范围','实际测量体脂率','<Sheet'])assert.ok(!wizard.includes(removed),removed);
  assert.match(wizard,/calculateBmi\(weight,height\)/);
  assert.match(wizard,/BMI_BANDS\.map/);
  assert.match(wizard,/position!==null/);
  assert.match(wizard,/中国标准/);
  assert.match(screen,/setInput\(\{\.\.\.data,healthScope:'general'\}\)/);
  assert.match(screen,/const extra:ProfileDetails=\{\.\.\.details,birthDate:null,measuredBodyFatPercent:null\}/);
  assert.match(screen,/setStep\(step-1\)/);assert.match(screen,/footer=\{footer\}/);assert.match(screen,/confirmNutritionPlan\(db, preview.id, now\(\)\)/);
  assert.match(screen,/draftAssessment.kind === 'eligible' \? '保存并预览参考目标' : '保存档案（暂不生成目标）'/);
  assert.match(screen,/save\(draftAssessment\.kind==='eligible'\)/);
  assert.doesNotMatch(screen,/仅保存档案/);
  assert.doesNotMatch(wizard,/男性参数|女性参数|选择公式使用的研究参数|仅供适用的能量公式/);
  assert.match(read('src/features/me/StaticScreens.tsx'),/<ProfileSummary/);assert.match(read('App.tsx'),/initialStep=\{route.step\}/);
  assert.doesNotMatch(wizard,/DeepSeekChat|runPendingJobs|fetch\(/);
});


test('仅年龄档案沿用现有结构保存，生日和体脂留空、默认普通成人，确认前不启用目标',async()=>{
  const env=await makeEnv();try{
    const input=effectiveProfile({...emptyHealthInput(),sex:'male',activity:'moderate',healthScope:'general'},
      {age:'30',heightCm:'180',weightKg:'80',bodyFat:''},'',true,NOW);
    const profile=await saveHealthProfile(env.deps.db,input,null,NOW,emptyProfileDetails());
    await prepareNutritionPlan(env.deps.db,'age-only',profile.revision,NOW);
    const state=await loadPlanningState(env.deps.db,NOW);
    assert.equal(state.profile?.input.age,30);assert.equal(state.profile?.input.healthScope,'general');
    assert.equal(state.profile?.details?.birthDate,null);assert.equal(state.profile?.details?.measuredBodyFatPercent,null);
    assert.equal(state.current,null);assert.equal(state.draft?.id,'age-only');assert.equal(env.calls.length,0);
    assert.deepEqual(MIGRATIONS.map(m=>m.version),[1,2,3,4,5,6,7,8]);
  }finally{env.cleanup();}
});
test('年龄沿用1–120整数校验，空值可存档，非法值不被身高取整逻辑接受',()=>{
  for(const age of [1,19,30,64,120])assert.equal(assessHealth({...INPUT,age}).errors.age,undefined);
  for(const raw of ['0','0.5','30.5','121','1e2','-1']){
    const input=effectiveProfile(INPUT,{age:raw,heightCm:'180',weightKg:'80',bodyFat:''},'',true,NOW);
    assert.ok(assessHealth(input).errors.age,raw);
  }
  assert.equal(effectiveProfile(INPUT,{age:'',heightCm:'180',weightKg:'80',bodyFat:''},'',true,NOW).age,null);
});

test('19–64岁 BMI 与营养目标适用年龄一致',()=>{
  for (const age of [19,64]) {
    assert.ok(bodyMetrics({...INPUT,age}));
    assert.equal(assessHealth({...INPUT,age}).kind,'eligible');
  }
});
