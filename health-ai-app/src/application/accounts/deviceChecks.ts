/** Private synthetic acceptance harness, guarded by both dev flag and native test identity. */
import { File, Paths } from 'expo-file-system';
import { nativeApplicationId } from '../../../modules/native-config/index.ts';
import { createAppDeps } from '../../bootstrap/composition.ts';
import { KEY_TEST_IMAGE_BASE64 } from '../../infrastructure/deepseek/keyTestImage.ts';
import { submitPhoto } from '../submitPhoto.ts';
import { createHealthPlanning } from '../healthPlanning.ts';
import { accountSession as auth, initializeAccountRegistry, closeAccountDataset, activateAccountDataset, backupLegacyDataset } from './runtime.ts';
import { AccountError } from './api.ts';
import { isAccountDevelopmentEnabled } from '../../config/accountFlags.ts';
const password = 'Synthetic-Only-Password-1234';
const emailA = 'synthetic-a@example.com';
const emailB = 'synthetic-b@example.com';
interface Marker { stage: 'kill' | 'complete'; meal: string; sha: string; path: string; planId: string; owner: string }
export async function runAccountDeviceChecks(event: (label: string) => void) {
  if (!isAccountDevelopmentEnabled() || !['com.aihealth.mvp.accounttest', 'com.aihealth.mvp.accounttest2'].includes(nativeApplicationId ?? '')) throw new Error(`仅独立合成数据测试包可运行：${String(nativeApplicationId)}`);
  const output = new File(Paths.document, 'account-device-results.json');
  const checkpoint = new File(Paths.document, 'account-device-checkpoint.json');
  const results: string[] = [];
  const check = (value: unknown, label: string) => { if (!value) throw new Error(label); results.push(label); output.write(JSON.stringify({ passed: results })); event(label); };
  const registry = await initializeAccountRegistry();
  await closeAccountDataset();
  const login = async (email: string) => {
    try { return await auth.register(email, password); }
    catch (error) {
      if (!(error instanceof AccountError) || error.code !== 'email_in_use') throw error;
      return auth.login(email, password);
    }
  };
  const fixture = new File(Paths.cache, 'account-synthetic.jpg');
  fixture.write(KEY_TEST_IMAGE_BASE64, { encoding: 'base64' });
  let marker: Marker;
  if (!checkpoint.exists) {
    const legacy = await registry.guest();
    if (!legacy.legacy) throw new Error('需要全新独立测试包，不能重置现有数据');
    await activateAccountDataset(legacy);
    const deps = await createAppDeps();
    const meal = await submitPhoto(deps, { clientOpId: deps.newId(), sourceUri: fixture.uri, captureSource: 'library', width: 1, height: 1 });
    // Seed a pre-account historical fixture only inside the native test identity.
    const planning = createHealthPlanning({ ...deps, canCreateHealthProfile: () => true });
    const profile = await planning.save({ age: 30, heightCm: 170, weightKg: 64, sex: 'female', activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null);
    const plan = await planning.preview(profile.revision); await planning.confirm(plan.id);
    const photo = await deps.db.getFirstAsync<{ relative_path: string; sha256: string }>('SELECT relative_path,sha256 FROM meal_photos WHERE meal_id=?', [meal.mealId]);
    await closeAccountDataset();
    const a = await login(emailA);
    marker = { stage: 'kill', meal: meal.mealId, sha: photo!.sha256, path: photo!.relative_path, planId: plan.id, owner: a.id };
    checkpoint.write(JSON.stringify(marker));
    await registry.select(a.id, 'legacy', async () => {
      await backupLegacyDataset();
      check(true, 'KILL_READY：已完成一致性备份，请强制停止测试包后重开');
      await new Promise<void>(() => undefined);
      throw new Error('unreachable');
    });
    return;
  }
  marker = JSON.parse(checkpoint.textSync()) as Marker;
  const a = await login(emailA);
  check(a.id === marker.owner, '进程重启后账号身份恢复');
  check(await registry.canClaim(a.id), '中断关联可由原账号恢复');
  check(!await registry.canClaim('another-owner'), '中断关联不能被其他账号认领');
  const ownedA = await registry.select(a.id, 'legacy', backupLegacyDataset);
  await activateAccountDataset(ownedA);
  const depsA = await createAppDeps();
  const original = await depsA.db.getFirstAsync<{ id: string }>('SELECT id FROM meals WHERE id=?', [marker.meal]);
  check(original?.id === marker.meal, '历史饮食记录完整保留');
  check(await depsA.files.sha256(marker.path) === marker.sha, '历史照片SHA256不变且URI可读');
  const planningA = await createHealthPlanning(depsA).read();
  check(planningA.profile?.input.weightKg === 64 && planningA.current?.id === marker.planId, '体重档案和营养计划快照保持');
  const stale = depsA.db;
  await auth.logout(); await closeAccountDataset();
  const guest = await registry.guest(); check(guest.dataset_id !== ownedA.dataset_id, 'A退出后游客不能打开A数据集');
  const b = await login(emailB);
  const ownedB = await registry.owned(b.id) ?? await registry.select(b.id, 'empty', backupLegacyDataset);
  await activateAccountDataset(ownedB);
  const depsB = await createAppDeps();
  check(await depsB.db.getFirstAsync('SELECT id FROM meals WHERE id=?', [marker.meal]) === null, 'B看不到A饮食记录');
  check((await createHealthPlanning(depsB).read()).profile === null, 'B看不到A体重和档案');
  let staleBlocked = false;
  try { await stale.runAsync("INSERT INTO app_settings VALUES('late-A-response','should-not-write')"); } catch { staleBlocked = true; }
  check(staleBlocked && await depsB.db.getFirstAsync("SELECT value FROM app_settings WHERE key='late-A-response'") === null, '旧账号迟到回调被关闭连接租约拒绝');
  const bMeal = await submitPhoto(depsB, { clientOpId: depsB.newId(), sourceUri: fixture.uri, captureSource: 'library', width: 1, height: 1 });
  const bPhoto = await depsB.db.getFirstAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE meal_id=?', [bMeal.mealId]);
  check(!!bPhoto && depsB.files.toUri(bPhoto.relative_path).includes('/datasets/'), 'B照片只写独立目录');
  await auth.restore(); check(auth.state.user?.id === b.id && auth.state.phase === 'ready', '安全存储恢复登录并轮换不透明Token');
  await auth.logout(); await closeAccountDataset();
  await login(emailA); await activateAccountDataset((await registry.owned(a.id))!);
  const again = await createAppDeps();
  check(await again.files.sha256(marker.path) === marker.sha, 'A再次登录照片仍完整');
  check(await again.db.getFirstAsync('SELECT id FROM meals WHERE id=?', [bMeal.mealId]) === null, 'A重新登录看不到B新记录');
  check(await again.db.getFirstAsync('SELECT id FROM ai_jobs WHERE meal_id=?', [marker.meal]) !== null, '旧识别任务和照片归属保留');
  await closeAccountDataset();
  marker.stage = 'complete'; checkpoint.write(JSON.stringify(marker));
  check(true, 'PASS：真机隔离和中断恢复检查完成，可进入账号界面');
}
