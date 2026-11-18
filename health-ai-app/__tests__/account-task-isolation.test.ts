import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv,writeFakePhoto,okCompletion,VALID_RECOGNITION } from './helpers/nodeAdapters.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { appendMealPhoto } from '../src/application/appendMealPhoto.ts';
import { runPendingJobs } from '../src/application/jobRunner.ts';
import { authorizeJobs,queueMealCorrection } from '../src/infrastructure/persistence/mealRepository.ts';
import { PROMPT_VERSION } from '../src/infrastructure/deepseek/config.ts';
import { DatasetLease } from '../src/application/accounts/datasets.ts';
import { withMaintenance } from '../src/infrastructure/maintenanceLock.ts';
for(const kind of ['camera','album-append','rerecognize','correction'] as const) test(`account switch during ${kind}: real SQLite, uncertain delivery, late write blocked, B unchanged`,async()=>{
  const a=await makeEnv();const b=await makeEnv();const lease=new DatasetLease();
  const db=new Proxy(a.deps.db,{get(target,key){const fn=Reflect.get(target,key);return typeof fn==='function'?(...args:unknown[])=>lease.run(()=>Promise.resolve(Reflect.apply(fn,target,args))):fn;}});
  const deps={...a.deps,db};
  try{
    await deps.keys.save('synthetic-task-key-for-offline-fixtures');await deps.keys.markVerified(1);const instance=(await deps.keys.verifiedInstance())!;
    const uri=await writeFakePhoto(a.srcDir,`${kind}.jpg`);
    const meal=await submitPhoto(deps,{clientOpId:deps.newId(),sourceUri:uri,captureSource:kind==='camera'?'camera':'library',width:1,height:1});
    let job=(await db.getFirstAsync<{id:string}>('SELECT id FROM ai_jobs WHERE meal_id=?',[meal.mealId]))!.id;
    if(kind!=='camera'){
      await authorizeJobs(db,[job],instance,deps.now(),'manual');await runPendingJobs(deps,{targetJobId:job,trigger:'manual'});
      if(kind==='album-append') job=(await appendMealPhoto(deps,{mealId:meal.mealId,clientOpId:deps.newId(),sourceUri:uri,captureSource:'library',width:1,height:1})).jobId;
      else{job=deps.newId();await queueMealCorrection(db,{mealId:meal.mealId,jobId:job,description:kind==='correction'?'合成局部纠正说明':'',promptVersion:PROMPT_VERSION,now:deps.now(),keyInstanceId:instance,rerecognize:kind==='rerecognize'});}
    }
    const before=(await db.getFirstAsync<{n:number}>('SELECT count(*) n FROM food_items'))!.n;
    await authorizeJobs(db,[job],instance,deps.now(),'manual');
    let release!:()=>void;let sent!:()=>void;const hold=new Promise<void>(r=>{release=r;});const started=new Promise<void>(r=>{sent=r;});
    a.setResponder(async()=>{sent();await hold;return okCompletion(VALID_RECOGNITION);});
    const controller=new AbortController();const running=runPendingJobs(deps,{targetJobId:job,trigger:'manual',signal:controller.signal});
    await started;controller.abort();release();await withMaintenance(async()=>undefined);await running;await lease.close();
    assert.equal((await a.deps.db.getFirstAsync<{state:string}>('SELECT state FROM job_cost_consents WHERE job_id=?',[job]))?.state,'delivery_uncertain');
    await assert.rejects(db.runAsync("INSERT INTO app_settings VALUES('late-A','forbidden')"));
    assert.equal((await b.deps.db.getFirstAsync<{n:number}>('SELECT count(*) n FROM meals'))?.n,0);
    const calls=a.calls.length;await runPendingJobs(a.deps,{localOnly:true,trigger:'app_start'});assert.equal(a.calls.length,calls);
    assert.equal((await a.deps.db.getFirstAsync<{n:number}>('SELECT count(*) n FROM food_items'))?.n,before);
  }finally{a.cleanup();b.cleanup();}
});
