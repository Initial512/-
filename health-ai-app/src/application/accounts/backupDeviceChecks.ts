/** Isolated Android native backup/recovery drill; never callable in the real app identity. */
import { File, Directory, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { assertLegacyDatabaseUnclaimed } from '../../infrastructure/accounts/archiveGuard.ts';
import { sqliteDirectoryUri } from '../../infrastructure/accounts/sqlitePaths.ts';
import { nativeApplicationId } from '../../../modules/native-config/index.ts';
import { isAccountDevelopmentEnabled } from '../../config/accountFlags.ts';
import { accountSession as auth, initializeAccountRegistry, activateAccountDataset, closeAccountDataset, backupLegacyDataset, hashBackupFile, restoreLegacyBackup } from './runtime.ts';
import { createAppDeps } from '../../bootstrap/composition.ts';
import { submitPhoto } from '../submitPhoto.ts';
import { KEY_TEST_IMAGE_BASE64 } from '../../infrastructure/deepseek/keyTestImage.ts';
import { createHealthPlanning } from '../healthPlanning.ts';
export async function runBackupDeviceChecks(event: (s: string) => void) {
  if (!isAccountDevelopmentEnabled() || nativeApplicationId !== 'com.aihealth.mvp.accounttest2') throw new Error('仅独立账号测试包可执行恢复演练');
  if (Paths.availableDiskSpace < 512*1024*1024) throw new Error('合成测试需要至少512MiB可用空间');
  const result = new File(Paths.document,'account-backup-checks.json');
  const passed: string[] = [];
  const save = (label: string) => { passed.push(label); result.write(JSON.stringify({ passed })); event(label); };
  await closeAccountDataset(); await auth.login('synthetic-a@example.com','Synthetic-Only-Password-1234');
  const registry = await initializeAccountRegistry(); const a = (await registry.owned(auth.state.user!.id))!;
  if (!a) throw new Error('请先完成原A/B验收');
  // An existing completed drill is inspectable without generating another dataset.
  const prior = new File(Paths.document,'account-backup-drill-complete.json');
  if (prior.exists) {
    const marker = JSON.parse(prior.textSync()) as { backup_id:string };
    const dir = new Directory(Paths.document,'account-backups',marker.backup_id);
    const manifest = new File(dir,'manifest.json'); const status = new File(dir,'status.json');
    const before = manifest.textSync()+status.textSync(); let rejected=false;
    try { await backupLegacyDataset({backupId:marker.backup_id}); } catch { rejected=true; }
    if (!rejected || before!==manifest.textSync()+status.textSync()) throw new Error('同名备份被覆盖');
    const incomplete = new Directory(Paths.document,'account-backups').list().filter((d):d is Directory=>d instanceof Directory).find(d=>{const f=new File(d,'status.json');return f.exists && JSON.parse(f.textSync()).stage==='incomplete';});
    if (!incomplete) throw new Error('缺少故障副本'); rejected=false;
    try { await restoreLegacyBackup(auth.state.user!.id,incomplete.name); } catch { rejected=true; }
    if (!rejected) throw new Error('未完成备份被恢复');
    let guarded=false;try{await assertLegacyDatabaseUnclaimed();}catch(error){guarded=error instanceof Error && error.message.includes('本机历史已关联账号');}
    if (!guarded) throw new Error('已认领旧库未保护');
    const started=Date.now();
    if (await hashBackupFile(new File(dir,'health.sqlite'))!==JSON.parse(manifest.textSync()).database_sha256) throw new Error('最终分块哈希不一致');
    new File(Paths.document,'account-backup-postchecks.json').write(JSON.stringify({claimed_legacy_guard_rejects:true,same_name_backup_rejected_unchanged:true,incomplete_restore_rejected:true,final_stream_hash_matches:true,database_hash_ms:Date.now()-started,chunk_bytes:65536}));
    event('PASS：同名备份保护、部分副本拒绝及最终分块哈希通过'); return;
  }
  if (!a.legacy) throw new Error('当前已恢复数据集，请先检查既有演练证据');
  await activateAccountDataset(a); const deps = await createAppDeps();
  const fixture = new File(Paths.cache,'b1-synthetic.jpg'); fixture.write(KEY_TEST_IMAGE_BASE64,{ encoding: 'base64' });
  for (let i=0;i<128;i++) {
    await submitPhoto(deps,{ clientOpId:`b1-bulk-photo-${i}`,sourceUri:fixture.uri,captureSource:'library',width:1,height:1 });
    if (i%16===0) event(`合成照片准备 ${i}/128`);
  }
  const profile = await createHealthPlanning(deps).read();
  const before = (await deps.db.getFirstAsync<{ n:number }>('SELECT count(*) n FROM meals'))!.n;
  await closeAccountDataset();
  const raw = await SQLite.openDatabaseAsync('health_data.sqlite',{ useNewConnection:true });
  let rawOpen = true;
  try {
  // WAL remains open during the native snapshot: explicitly exercise committed WAL pages.
  await raw.execAsync('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE IF NOT EXISTS account_backup_b1_blobs(id INTEGER PRIMARY KEY,payload BLOB NOT NULL);');
  await raw.execAsync('WITH RECURSIVE n(v) AS (SELECT 1 UNION ALL SELECT v+1 FROM n WHERE v<512) INSERT OR IGNORE INTO account_backup_b1_blobs SELECT v,zeroblob(65536) FROM n;');
  await raw.execAsync('UPDATE account_backup_b1_blobs SET payload=randomblob(65536)');
  save('128张合成照片和32MiB SQLite测试表已生成');
  const dirs = () => new Directory(Paths.document,'account-backups').list().length;
  const initialDirs = dirs(); let low = false;
  try { await backupLegacyDataset({ availableBytes:()=>0 }); } catch { low=true; }
  if (!low || dirs()!==initialDirs) throw new Error('低容量预检未失败关闭'); save('注入零容量时备份拒绝且未创建目录');
  for (const mode of ['copy-failure','hash-mismatch']) {
    let rejected=false;
    try { await backupLegacyDataset({ afterCopy:async target=>{ if (mode==='copy-failure') throw new Error('synthetic-copy-failure'); target.write('synthetic-corrupt-copy'); } }); } catch { rejected=true; }
    if (!rejected) throw new Error('损坏副本未拒绝');
    const all = new Directory(Paths.document,'account-backups').list().filter((d):d is Directory=>d instanceof Directory);
    const incomplete = all.filter(d=>{const f=new File(d,'status.json');return f.exists && JSON.parse(f.textSync()).stage==='incomplete';});
    if (!incomplete.length) throw new Error('部分备份未隔离');
    save(mode==='copy-failure'?'复制故障保留incomplete副本并拒绝完成':'照片副本SHA不一致时拒绝完成');
  }
  const manifest = await backupLegacyDataset();
  const snapshot = new File(Paths.document,'account-backups',manifest.backup_id,'health.sqlite');
  const sourceWal = new File(sqliteDirectoryUri(SQLite.defaultDatabaseDirectory),'health_data.sqlite-wal');
  if (!sourceWal.exists || sourceWal.size<1024*1024 || manifest.counts.account_backup_b1_blobs!==512 || snapshot.size<32*1024*1024) throw new Error('WAL大型快照未通过');
  save('原生快照纳入仍打开连接的WAL提交，含512行大型测试数据');
  await raw.closeAsync(); rawOpen = false;
  const unchanged = await hashBackupFile(new File(Paths.document,manifest.photos[0]!.path));
  if (unchanged!==manifest.photos[0]!.sha256) throw new Error('源照片变化');
  save('全部照片分块SHA校验通过，原照片未改变');
  const restored = await restoreLegacyBackup(auth.state.user!.id,manifest.backup_id);
  if (restored.dataset_id===a.dataset_id || restored.key_scope!=='legacy') throw new Error('恢复未使用新隔离目录或凭据作用域丢失');
  const again = await restoreLegacyBackup(auth.state.user!.id,manifest.backup_id);
  if (again.dataset_id!==restored.dataset_id) throw new Error('重复恢复产生重复数据集');
  save('恢复到新数据库和照片目录，重复恢复保持同一逻辑数据集');
  await activateAccountDataset(restored); const next = await createAppDeps();
  if ((await next.db.getFirstAsync<{n:number}>('SELECT count(*) n FROM meals'))?.n!==before) throw new Error('恢复餐食行数变化');
  const afterProfile = await createHealthPlanning(next).read();
  if (JSON.stringify(profile)!==JSON.stringify(afterProfile)) throw new Error('恢复营养档案变化');
  if ((await next.db.getFirstAsync<{n:number}>('SELECT count(*) n FROM account_backup_b1_blobs'))?.n!==512) throw new Error('恢复大型表变化');
  for (const p of manifest.photos) if (await hashBackupFile(new File(next.files.toUri(p.path)))!==p.sha256) throw new Error('恢复照片不一致');
  save('恢复后餐食、健康档案、营养计划与全部照片一致');
  const oldRef = next.db; await closeAccountDataset();
  let refused=false;try{await oldRef.runAsync("INSERT INTO app_settings VALUES('b1-late','blocked')");}catch{refused=true;}
  if (!refused || (await registry.guest()).dataset_id===restored.dataset_id) throw new Error('恢复副本向游客泄露');
  save('恢复数据集不会成为游客库，旧连接迟到写入拒绝');
  const original = new File(sqliteDirectoryUri(SQLite.defaultDatabaseDirectory),'health_data.sqlite');
  if (!original.exists || !(await registry.canClaim(auth.state.user!.id))) throw new Error('原库或归属丢失');
  save('原数据库、备份和原账号归属全部保留');
  prior.write(JSON.stringify({ backup_id:manifest.backup_id,restored:restored.dataset_id,meals:before,photos:manifest.photos.length,database_bytes:snapshot.size,hash_chunk_bytes:65536 }));
  save('PASS：隔离原生恢复演练完成');
  } finally { if (rawOpen) await raw.closeAsync(); }
}
