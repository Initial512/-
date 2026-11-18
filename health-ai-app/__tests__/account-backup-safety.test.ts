import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { StreamingSha256,hashReader,HASH_CHUNK_BYTES } from '../src/application/accounts/streamHash.ts';
import { requireBackupSpace,validateBackupManifest,BACKUP_RESERVE_BYTES } from '../src/application/accounts/backupSafety.ts';
import { DatasetRegistry } from '../src/application/accounts/datasets.ts';
import { makeTempDir,openNodeDb } from './helpers/nodeAdapters.ts';
test('streaming SHA256 agrees with node crypto at block/padding/read boundaries', async () => {
  for (const length of [0,1,55,56,63,64,65,127,128,65535,65536,65537,2**20]) {
    const bytes=Uint8Array.from({length},(_,i)=>(i*37)&255);const h=new StreamingSha256();
    for(let i=0;i<length;i+=19)h.update(bytes.subarray(i,i+19));
    assert.equal(h.hex(),createHash('sha256').update(bytes).digest('hex'));
  }
});
test('large generated stream uses bounded chunks and closes on truncation or growth', async()=>{
  const size=64*1024*1024+7;let pos=0;let closed=false;let peak=0;const expected=createHash('sha256');
  const result=await hashReader({readBytes:async n=>{peak=Math.max(peak,n);const b=new Uint8Array(Math.min(n,size-pos)).fill(7);pos+=b.length;expected.update(b);return b;},close:()=>{closed=true;}},size);
  assert.equal(result,expected.digest('hex'));assert.equal(peak,HASH_CHUNK_BYTES);assert.ok(closed);
  for(const actual of [1,3]){let read=false;closed=false;await assert.rejects(hashReader({readBytes:async()=>{if(read)return new Uint8Array();read=true;return new Uint8Array(actual);},close:()=>{closed=true;}},2));assert.ok(closed);}
});
test('low disk and unknown capacity fail closed before allocating backup',()=>{
  assert.throws(()=>requireBackupSpace(BACKUP_RESERVE_BYTES,1024,1024));assert.throws(()=>requireBackupSpace(NaN,1,1));
  assert.equal(requireBackupSpace(BACKUP_RESERVE_BYTES+3072,1024,1024),BACKUP_RESERVE_BYTES+3072);
});
test('corrupt, incomplete or unsafe backup manifests are rejected',()=>{
  const m={backup_id:'synthetic-id',database_sha256:'a'.repeat(64),counts:{meals:1},photos:[{path:'photos/a.jpg',sha256:'b'.repeat(64),bytes:10}]};assert.equal(validateBackupManifest(m,'synthetic-id'),m);
  for(const altered of [{...m,backup_id:'other'},{...m,counts:{meals:-1}},{...m,photos:[{...m.photos[0],path:'../photos/a.jpg'}]},{...m,photos:[...m.photos,...m.photos]}])assert.throws(()=>validateBackupManifest(altered,'synthetic-id'));
});
test('interrupted restore resumes one private candidate, retains original and excludes guest',async()=>{
  const tmp=makeTempDir('account-restore-');let regdb=await openNodeDb(join(tmp.dir,'registry.sqlite'));
  try{
    let r=new DatasetRegistry(regdb.db,randomUUID);await r.init();const manifest={backup_id:'backup-example',database_sha256:'a'.repeat(64),counts:{meals:1},photos:[]};await r.select('A','legacy',async()=>manifest);
    let candidate='';await assert.rejects(r.restoreLegacy('A','backup-example',async d=>{candidate=d.dataset_id;throw new Error('simulated process death');}));
    assert.equal((await r.owned('A'))?.dataset_id,'legacy');assert.notEqual((await r.guest()).dataset_id,candidate);await assert.rejects(r.restoreLegacy('B','backup-example',async()=>undefined));
    regdb.close();regdb=await openNodeDb(join(tmp.dir,'registry.sqlite'));r=new DatasetRegistry(regdb.db,randomUUID);await r.init();
    const restored=await r.restoreLegacy('A','backup-example',async d=>assert.equal(d.dataset_id,candidate));assert.equal(restored.dataset_id,candidate);assert.equal(restored.key_scope,'legacy');assert.equal((await r.owned('A'))?.dataset_id,candidate);
    let repeated=false;await r.restoreLegacy('A','backup-example',async()=>{repeated=true;});assert.equal(repeated,false);
    assert.equal((await regdb.db.getFirstAsync<{n:number}>("SELECT count(*) n FROM datasets WHERE dataset_id='legacy' AND owner_user_id='A'"))?.n,1);
    assert.equal((await regdb.db.getFirstAsync<{n:number}>('SELECT count(*) n FROM dataset_restores'))?.n,1);assert.notEqual((await r.guest()).dataset_id,candidate);
  }finally{regdb.close();tmp.cleanup();}
});

 test('SQLite file paths normalize for Expo File without accepting remote paths',async()=>{const {sqliteDirectoryUri}=await import('../src/infrastructure/accounts/sqlitePaths.ts');assert.equal(sqliteDirectoryUri('/data/user/0/test/files/SQLite/'),'file:///data/user/0/test/files/SQLite/');assert.equal(sqliteDirectoryUri('file:///data/SQLite/'),'file:///data/SQLite/');assert.throws(()=>sqliteDirectoryUri('https://example.com'));});

test('unregistered identity cannot create profile; registered can; old history remains accessible',async()=>{
  const {makeEnv}=await import('./helpers/nodeAdapters.ts');const {createHealthPlanning}=await import('../src/application/healthPlanning.ts');
  const env=await makeEnv();const input={age:30,heightCm:170,weightKg:64,sex:'female' as const,activity:'moderate' as const,goal:'maintain' as const,healthScope:'general' as const};
  try{
    const guest=createHealthPlanning({...env.deps,canCreateHealthProfile:()=>false});await assert.rejects(guest.save(input,null),/注册/);assert.equal((await guest.read()).profile,null);
    const account=createHealthPlanning({...env.deps,canCreateHealthProfile:()=>true});const profile=await account.save(input,null);assert.equal((await guest.read()).profile?.input.weightKg,64);
    await guest.save({...input,weightKg:65},profile.revision);assert.equal((await guest.read()).profile?.input.weightKg,65);
  }finally{env.cleanup();}
});
