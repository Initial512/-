import test from 'node:test';
import assert from 'node:assert/strict';
import { readAlbumThumbnail, type AlbumPermission } from '../src/features/meals/albumThumbnail.ts';

const granted: AlbumPermission = {granted:true,canAskAgain:true,accessPrivileges:'all'};
const limited: AlbumPermission = {granted:false,canAskAgain:true,accessPrivileges:'limited'};
const denied: AlbumPermission = {granted:false,canAskAgain:false,accessPrivileges:'none'};
test('full and partial photo access read only the latest accessible image, without requesting again', async () => {
  for (const permission of [granted, limited]) {
    let requests=0, reads=0;
    assert.equal(await readAlbumThumbnail({permission:async()=>permission,request:async()=>{requests++;return granted;},latest:async()=>{reads++;return 'content://recent';}}),'content://recent');
    assert.equal(requests,0); assert.equal(reads,1);
  }
});
test('first request supports limited access; denial never reads assets or blocks the camera', async () => {
  for (const answer of [limited,denied]) {
    let reads=0, requests=0;
    const uri=await readAlbumThumbnail({permission:async()=>({...denied,canAskAgain:true}),request:async()=>{requests++;return answer;},latest:async()=>{reads++;return 'content://selected';}});
    assert.equal(requests,1);assert.equal(reads,answer===limited?1:0);assert.equal(uri,answer===limited?'content://selected':null);
  }
});
test('permanent denial, empty album and every failing port silently fall back to the album icon', async () => {
  assert.equal(await readAlbumThumbnail({permission:async()=>denied,request:async()=>{throw Error('must not request');},latest:async()=>{throw Error('must not read');}}),null);
  assert.equal(await readAlbumThumbnail({permission:async()=>granted,request:async()=>granted,latest:async()=>null}),null);
  for (const failing of ['permission','request','latest'] as const) {
    const ports={permission:async()=>({...denied,canAskAgain:true}),request:async()=>granted,latest:async():Promise<string|null>=>'content://recent'};
    ports[failing]=async()=>{throw Error('unavailable');};
    assert.equal(await readAlbumThumbnail(ports),null);
  }
});
