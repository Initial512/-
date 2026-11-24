import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodyMetrics, effectiveProfile, emptyProfileDetails, pickProfileDetails, validateProfileDetails } from '../src/domain/health/profileDetails.ts';
import { assessHealth, emptyHealthInput, type HealthInput } from '../src/domain/health/nutritionPlan.ts';
import { confirmNutritionPlan, loadPlanningState, prepareNutritionPlan, saveHealthProfile } from '../src/infrastructure/persistence/healthRepository.ts';
import { makeEnv } from './helpers/nodeAdapters.ts';
import { MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
const NOW=new Date(2026,9,31,12).getTime();
const INPUT:HealthInput={age:30,heightCm:180,weightKg:80,sex:'male',activity:'moderate',goal:'maintain',healthScope:'general'};
const DETAILS={exerciseFrequency:'one_two'} as const;
const read=(p:string)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');

test('不再支持生日：旧版存下的 birthDate / measuredBodyFatPercent 读取时丢弃，只保留声明字段',()=>{
  assert.deepEqual(pickProfileDetails({birthDate:'1996-10-31',exerciseFrequency:'one_two',measuredBodyFatPercent:20}),DETAILS);
  assert.equal(Object.hasOwn(pickProfileDetails({measuredBodyFatPercent:20})!, 'measuredBodyFatPercent'), false);
  assert.equal(pickProfileDetails(null),null);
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
  assert.equal(bodyMetrics({...INPUT,healthScope:null}),null);
});
test('系统默认成人范围可生成通用参考，但与显式用户适用性声明保持区分',()=>{
  const input={...INPUT,healthScope:emptyHealthInput().healthScope};
  assert.equal(input.healthScope,'default_adult');
  assert.equal(assessHealth(input).kind,'eligible');
  assert.ok(bodyMetrics(input));
  for(const age of [18,65]) {
    assert.equal(assessHealth({...input,age}).kind,'unsupported');
    assert.equal(bodyMetrics({...input,age}),null);
  }
});
test('不提供生理参数可保存不适用档案，但不产生能量建议',()=>{
  const result=assessHealth({...INPUT,sex:'not_applicable'});assert.equal(result.kind,'unsupported');assert.equal(Object.hasOwn(result,'estimate'),false);
});
test('步间草稿派生不修改原对象，年龄只取用户填写的数字',()=>{
  const input=emptyHealthInput();const original=JSON.stringify(input);const n={age:'30',heightCm:'180.5',weightKg:'80.2'};
  assert.equal(input.healthScope,'default_adult');
  assert.equal(effectiveProfile(input,n).age,30);assert.equal(effectiveProfile(input,{...n,age:''}).age,null);
  assert.equal(effectiveProfile(input,n).heightCm,181);
  assert.equal(JSON.stringify(input),original);
});
test('补充资料只接受声明字段，运动频率非法值被拒绝',()=>{
  assert.equal(validateProfileDetails(DETAILS),true);
  assert.equal(validateProfileDetails({exerciseFrequency:null}),true);
  assert.equal(validateProfileDetails({exerciseFrequency:'bogus' as never}),false);
});
test('旧版只存年龄：补充资料为空，不推断生日；schema v5增量字段保持兼容',async()=>{
  const env=await makeEnv();try{
    await saveHealthProfile(env.deps.db,INPUT,null,NOW);const state=await loadPlanningState(env.deps.db,NOW);
    assert.equal(state.profile?.input.age,30);assert.deepEqual(state.profile?.details,emptyProfileDetails());
    assert.deepEqual(MIGRATIONS.map(m=>m.version),MIGRATIONS.map((_,index)=>index+1));assert.equal(env.calls.length,0);
  }finally{env.cleanup();}
});
test('内容未变的重复保存不写库、不升 revision（带与不带补充资料）',async()=>{
  const env=await makeEnv();try{
    const p=await saveHealthProfile(env.deps.db,INPUT,null,NOW,DETAILS);
    const same=await saveHealthProfile(env.deps.db,{...INPUT},p.revision,NOW+1,{...DETAILS});
    assert.equal(same.revision,p.revision);assert.equal(same.updatedAt,p.updatedAt);
    const noDetails=await saveHealthProfile(env.deps.db,INPUT,p.revision,NOW+2);
    assert.equal(noDetails.revision,p.revision);
    const changed=await saveHealthProfile(env.deps.db,INPUT,p.revision,NOW+3,{exerciseFrequency:'three_four'});
    assert.equal(changed.revision,p.revision+1);
  }finally{env.cleanup();}
});
test('新补充资料与档案原子保存、跨读预填；编辑不覆盖确认目标',async()=>{
  const env=await makeEnv();try{
    const p=await saveHealthProfile(env.deps.db,INPUT,null,NOW,DETAILS);
    const draft=await prepareNutritionPlan(env.deps.db,'profile-plan',p.revision,NOW);const old=await confirmNutritionPlan(env.deps.db,draft.id,NOW);
    const changed=await saveHealthProfile(env.deps.db,{...INPUT,weightKg:82},p.revision,NOW+1,DETAILS);
    const state=await loadPlanningState(env.deps.db,NOW+1,{includePlanDetails:true});assert.deepEqual(state.profile?.details,DETAILS);assert.equal(state.profile?.revision,changed.revision);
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
test('运动次数不直接改变能量活动系数；年龄不随日期自动变化，草稿照常确认',async()=>{
  const env=await makeEnv();try{
    const now=new Date(2026,9,30,12).getTime();const p=await saveHealthProfile(env.deps.db,{...INPUT,age:29},null,now,DETAILS);
    const draft=await prepareNutritionPlan(env.deps.db,'age-draft',p.revision,now);
    assert.equal((await confirmNutritionPlan(env.deps.db,draft.id,NOW)).id,'age-draft');
    const unchanged=assessHealth(INPUT);assert.equal(unchanged.kind,'eligible');if(unchanged.kind==='eligible')assert.equal(unchanged.estimate.activityFactor,1.6);
  }finally{env.cleanup();}
});
test('UI接线：五步骤、仅年龄刻度尺、精简身体步骤与原确认API',()=>{
  const wizard=read('src/features/health/ProfileWizardStep.tsx');const screen=read('src/features/health/HealthProfileScreen.tsx');
  for(const title of ['先来认识你','你的年龄是？','了解你的身体','你平时运动多吗？','你的健康目标'])assert.ok(wizard.includes(title));
  assert.match(wizard,/<BodyRuler label="年龄" unit="岁" step=\{1\} min=\{1\} max=\{120\} defaultValue=\{30\} integerOnly/);
  for(const removed of ['DateTimePicker','出生日期','YYYY-MM-DD','改为填写','先确认身体指标','查看适用范围','实际测量体脂率','<Sheet'])assert.ok(!wizard.includes(removed),removed);
  assert.match(wizard,/bodyMetrics\(input\)/);
  assert.match(wizard,/classifyBmi\(bmi\)/);
  assert.match(wizard,/bmiPosition\(bmi\)/);
  assert.match(wizard,/<EnergyBar value=\{position\} variant="scale"/);
  assert.match(wizard,/中国标准/);
  assert.match(screen,/const extra: ProfileDetails = \{ \.\.\.details \}/);
  assert.doesNotMatch(screen,/birthDate|年龄已随生日变化/);
  assert.match(screen,/setStep\(step-1\)/);assert.match(screen,/footer=\{footer\}/);assert.match(screen,/planning\.confirm\(preview\.id\)/);
  assert.doesNotMatch(wizard,/营养目标适用性/);
  assert.match(screen,/data\.healthScope === 'general' \|\| data\.healthScope === null \? 'default_adult' : data\.healthScope/);
  assert.doesNotMatch(screen,/仅保存档案/);
  assert.doesNotMatch(wizard,/男性参数|女性参数|选择公式使用的研究参数|仅供适用的能量公式/);
  assert.match(read('src/features/me/StaticScreens.tsx'),/<ProfileSummary/);assert.match(read('src/app/screens/AppRouter.tsx'),/initialStep=\{route.step\}/);
  assert.doesNotMatch(wizard,/DeepSeekChat|runPendingJobs|fetch\(/);
});


test('年龄档案沿用现有结构保存，生日留空、默认普通成人，确认前不启用目标',async()=>{
  const env=await makeEnv();try{
    const input=effectiveProfile({...emptyHealthInput(),sex:'male',activity:'moderate',healthScope:'general'},
      {age:'30',heightCm:'180',weightKg:'80'});
    const profile=await saveHealthProfile(env.deps.db,input,null,NOW,emptyProfileDetails());
    await prepareNutritionPlan(env.deps.db,'age-only',profile.revision,NOW);
    const state=await loadPlanningState(env.deps.db,NOW,{includePlanDetails:true});
    assert.equal(state.profile?.input.age,30);assert.equal(state.profile?.input.healthScope,'general');
    assert.equal(state.current,null);assert.equal(state.draft?.id,'age-only');assert.equal(env.calls.length,0);
    assert.deepEqual(MIGRATIONS.map(m=>m.version),MIGRATIONS.map((_,index)=>index+1));
  }finally{env.cleanup();}
});
test('年龄沿用1–120整数校验，空值可存档，非法值不被身高取整逻辑接受',()=>{
  for(const age of [1,19,30,64,120])assert.equal(assessHealth({...INPUT,age}).errors.age,undefined);
  for(const raw of ['0','0.5','30.5','121','1e2','-1']){
    const input=effectiveProfile(INPUT,{age:raw,heightCm:'180',weightKg:'80'});
    assert.ok(assessHealth(input).errors.age,raw);
  }
  assert.equal(effectiveProfile(INPUT,{age:'',heightCm:'180',weightKg:'80'}).age,null);
});

test('19–64岁 BMI 与营养目标适用年龄一致',()=>{
  for (const age of [19,64]) {
    assert.ok(bodyMetrics({...INPUT,age}));
    assert.equal(assessHealth({...INPUT,age}).kind,'eligible');
  }
});
