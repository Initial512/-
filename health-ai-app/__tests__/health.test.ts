import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { test } from 'node:test';
import { ACTIVITIES, assessHealth, emptyHealthInput, LEGACY_METHOD_VERSION_V1, METHOD_VERSION, parseHealthNumber, REVIEW_PERIOD_MS, reviewStatus, type HealthInput } from '../src/domain/health/nutritionPlan.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { confirmNutritionPlan, estimateFromPlan, loadPlanningState, prepareNutritionPlan, saveHealthProfile, skipHealthOnboarding } from '../src/infrastructure/persistence/healthRepository.ts';
import { createMealWithPhotoAndJob } from '../src/infrastructure/persistence/mealRepository.ts';
import { MIGRATIONS, migrate } from '../src/infrastructure/persistence/migrations.ts';
import { makeEnv, makeTempDir, openNodeDb, TEST_KEY } from './helpers/nodeAdapters.ts';

// Independently constructed synthetic data only. No device data is read by tests.
const NOW = Date.UTC(2026, 9, 27, 4);
const INPUT: HealthInput = { age: 30, heightCm: 180, weightKg: 80, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' };
const estimate = (input: HealthInput = INPUT) => {
  const result = assessHealth(input);
  assert.equal(result.kind, 'eligible');
  if (result.kind !== 'eligible') throw new Error('fixture invalid');
  return result.estimate;
};
async function envTest(fn: (env: Awaited<ReturnType<typeof makeEnv>>) => Promise<void>) {
  const env = await makeEnv(); try { await fn(env); } finally { env.cleanup(); }
}
async function confirmed(env: Awaited<ReturnType<typeof makeEnv>>, id = 'p1') {
  const profile = await saveHealthProfile(env.deps.db, INPUT, null, NOW);
  const draft = await prepareNutritionPlan(env.deps.db, id, profile.revision, NOW);
  return confirmNutritionPlan(env.deps.db, draft.id, NOW);
}

test('建档：Mifflin 男性 kg/cm/周岁公式基准，目标舍入及宏量能量守恒', () => {
  const e = estimate();
  assert.equal(e.restingKcal, 1780); assert.equal(e.activityFactor, 1.6);
  assert.equal(e.maintenanceKcal, 2848); assert.equal(e.kcal, 2850);
  assert.equal(e.protein, 142.5); assert.equal(e.fat, 95); assert.equal(e.carbs, 356.3);
  assert.ok(Math.abs(e.protein * 4 + e.fat * 9 + e.carbs * 4 - e.kcal) <= 1);
  assert.equal(e.methodVersion, METHOD_VERSION);
  assert.notEqual(e.input, INPUT);
});
test('建档：女性参数不是默认，独立公式基准为 1370.25 kcal', () => {
  const e = estimate({ ...INPUT, weightKg: 65, heightCm: 165, sex: 'female' });
  assert.equal(e.restingKcal, 1370.25);
  assert.equal(assessHealth({ ...INPUT, sex: null }).kind, 'incomplete');
  assert.equal(assessHealth({ ...INPUT, sex: 'not_applicable' }).kind, 'unsupported');
});
test('建档：四种活动水平采用已记录的 PAL，单调增加', () => {
  let previous = 0;
  for (const activity of Object.keys(ACTIVITIES) as (keyof typeof ACTIVITIES)[]) {
    const e = estimate({ ...INPUT, activity });
    assert.equal(e.maintenanceKcal, e.restingKcal * ACTIVITIES[activity]);
    assert.ok(e.kcal > previous); previous = e.kcal;
  }
});
test('建档 v2：维持/减脂/增重按缺口与盈余计算，goalFactor 由 kcal/维持量派生，不修改原始对象', () => {
  const keep = estimate();
  assert.equal(keep.goalFactor, keep.kcal / keep.maintenanceKcal); assert.equal(keep.goalNote, ''); assert.deepEqual(keep.safetyAdjustments, []);
  const loss = estimate({ ...INPUT, weightKg: 90, goal: 'lose' });
  assert.equal(loss.bmiBand, 'overweight');
  assert.equal(loss.kcal, Math.ceil((loss.maintenanceKcal - 500) / 10) * 10);
  assert.equal(loss.goalFactor, loss.kcal / loss.maintenanceKcal); assert.notEqual(loss.goalFactor, 0.9);
  assert.equal(loss.goalDeltaKcal, loss.kcal - loss.maintenanceKcal);
  assert.equal(loss.expectedWeeklyChangeKg, Math.round(loss.goalDeltaKcal * 7 / 7700 * 100) / 100);
  const gain = estimate({ ...INPUT, weightKg: 70, goal: 'gain' });
  assert.equal(gain.kcal, Math.round((gain.maintenanceKcal + 300) / 10) * 10);
  assert.equal(gain.goalFactor, gain.kcal / gain.maintenanceKcal); assert.notEqual(gain.goalFactor, 1.1);
  assert.equal(INPUT.goal, 'maintain');
});
test('建档：每一个必填参数缺失均不产生伪精确结果', () => {
  for (const key of Object.keys(INPUT) as (keyof HealthInput)[]) {
    assert.equal(assessHealth({ ...INPUT, [key]: null }).kind, 'incomplete');
  }
  assert.equal(assessHealth(emptyHealthInput()).kind, 'incomplete');
});
test('建档：拒绝非有限数、负数、小数年龄和越界输入', () => {
  for (const input of [{ age: NaN }, { weightKg: Infinity }, { heightCm: -1 }, { age: 30.5 }, { age: 121 }, { heightCm: 99.9 }, { heightCm: 250.1 }, { weightKg: 24.9 }, { weightKg: 350.1 }]) {
    assert.equal(assessHealth({ ...INPUT, ...input }).kind, 'invalid');
  }
  assert.equal(assessHealth({ ...INPUT, activity: 'constructor' as HealthInput['activity'] }).kind, 'invalid');
});
test('建档：数值字符串不猜单位、指数、小数逗号；空白保留缺失', () => {
  assert.equal(parseHealthNumber(' '), null); assert.equal(parseHealthNumber(' 65.5 '), 65.5);
  for (const s of ['70kg', '1e2', '65,5', '-70', '0x20', '.', '六十']) assert.ok(Number.isNaN(parseHealthNumber(s)));
});
test('建档：未成年、18 岁、65 岁以上和特殊/不确定健康状态不生成目标', () => {
  for (const input of [{ age: 17 }, { age: 18 }, { age: 65 }, { healthScope: 'special' as const }, { healthScope: 'unsure' as const }]) {
    assert.equal(assessHealth({ ...INPUT, ...input }).kind, 'unsupported');
  }
  assert.equal(assessHealth({ ...INPUT, age: 19 }).kind, 'eligible');
  assert.equal(assessHealth({ ...INPUT, age: 64 }).kind, 'eligible');
});
test('建档：低体重/重度肥胖、BMI 投影保护后无缺口和超重增重均不盲目给目标', () => {
  // 180 cm：50 kg 为 BMI 15.4，140 kg 为 43.2，60.2 kg 为 18.58（28 天投影保护后缺口 <100），78 kg 为 24.07（增重）。
  for (const input of [{ weightKg: 50 }, { weightKg: 140 }, { weightKg: 60.2, goal: 'lose' as const }, { weightKg: 78, goal: 'gain' as const }]) {
    assert.equal(assessHealth({ ...INPUT, ...input }).kind, 'unsupported');
  }
  assert.equal(assessHealth({ ...INPUT, goal: 'lose' }).kind, 'eligible');
});
test('建档：极端能量结果拒绝，不裁剪成貌似有效的默认目标', () => {
  assert.equal(assessHealth({ ...INPUT, heightCm: 250, weightKg: 200, activity: 'very_active' }).kind, 'unsupported');
  assert.equal(assessHealth({ ...INPUT, age: 64, heightCm: 145, weightKg: 40, sex: 'female', activity: 'sedentary' }).kind, 'unsupported');
});
test('建档：纯函数重复执行结果一致，无时钟/网络依赖', () => {
  const frozen = Object.freeze({ ...INPUT }); assert.deepEqual(estimate(frozen), estimate(frozen));
});
test('建档：不完整档案可持久化，无目标；跳过状态不影响餐食表', () => envTest(async ({ deps }) => {
  assert.equal((await loadPlanningState(deps.db, NOW)).onboardingSeen, false);
  await skipHealthOnboarding(deps.db);
  assert.equal((await loadPlanningState(deps.db, NOW)).onboardingSeen, true);
  const p = await saveHealthProfile(deps.db, { ...INPUT, weightKg: null }, null, NOW);
  assert.equal(p.eligibility, 'incomplete');
  await assert.rejects(prepareNutritionPlan(deps.db, 'd', p.revision, NOW), /incomplete/);
  assert.equal((await loadDashboard(deps.db, NOW, 480)).target, null);
  assert.equal((await deps.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM meals'))?.n, 0);
}));
test('建档：无效输入拒绝入库，现有档案保持不变', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW);
  await assert.rejects(saveHealthProfile(deps.db, { ...INPUT, weightKg: NaN }, 1, NOW), /invalid/);
  assert.equal((await loadPlanningState(deps.db, NOW)).profile?.input.weightKg, 80);
}));
test('计划：草稿不生效，明确确认后首页读取真实目标，摄入不受目标影响', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW);
  const draft = await prepareNutritionPlan(deps.db, 'draft', 1, NOW);
  assert.equal(draft.confirmed_at, null); assert.equal(draft.version, null);
  assert.equal((await loadDashboard(deps.db, NOW, 480)).target, null);
  const plan = await confirmNutritionPlan(deps.db, 'draft', NOW + 1);
  assert.equal(plan.version, 1); assert.equal(plan.effective_at, NOW + 1);
  assert.equal((await loadDashboard(deps.db, NOW, 480)).target, null);
  const home = await loadDashboard(deps.db, NOW + 1, 480);
  assert.equal(home.target?.kcal, 2850); assert.equal(home.total?.kcal, 0);
  assert.deepEqual(estimateFromPlan(plan), estimate());
}));
test('规划状态默认不查草稿/历史，显式请求时才读取', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW);
  await prepareNutritionPlan(deps.db, 'lean-draft', 1, NOW);
  const lean = await loadPlanningState(deps.db, NOW + 1);
  assert.equal(lean.draft, null);
  assert.deepEqual(lean.history, []);
  const detailed = await loadPlanningState(deps.db, NOW + 1, { includePlanDetails: true });
  assert.equal(detailed.draft?.id, 'lean-draft');
  assert.deepEqual(detailed.history, []);
}));
test('计划：重复预览/确认幂等，并发确认同一草稿只产生一个版本', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW);
  const a = await prepareNutritionPlan(deps.db, 'd', 1, NOW);
  assert.deepEqual(await prepareNutritionPlan(deps.db, 'd', 1, NOW), a);
  const [p, q] = await Promise.all([confirmNutritionPlan(deps.db, 'd', NOW), confirmNutritionPlan(deps.db, 'd', NOW + 1)]);
  assert.equal(p.version, q.version); assert.equal(p.confirmed_at, q.confirmed_at);
  assert.equal((await loadPlanningState(deps.db, NOW + 2, { includePlanDetails: true })).history.length, 1);
}));
test('计划：修改有效档案不覆盖原计划，新计划确认后保留版本链和旧输入快照', () => envTest(async (env) => {
  const { db } = env.deps; const original = await confirmed(env);
  await saveHealthProfile(db, { ...INPUT, weightKg: 85 }, 1, NOW + 1);
  assert.equal((await loadDashboard(db, NOW + 1, 480)).target?.kcal, original.kcal_target);
  await prepareNutritionPlan(db, 'p2', 2, NOW + 2);
  assert.equal((await loadDashboard(db, NOW + 2, 480)).target?.kcal, original.kcal_target);
  const updated = await confirmNutritionPlan(db, 'p2', NOW + 3);
  assert.equal(updated.version, 2); assert.equal(updated.previous_plan_id, original.id);
  assert.equal((await loadDashboard(db, NOW + 3, 480)).target?.kcal, updated.kcal_target);
  assert.equal(JSON.parse((await loadPlanningState(db, NOW + 3, { includePlanDetails: true })).history[1]!.input_json!).weightKg, 80);
}));
test('计划：旧页面修改档案或确认过期草稿被拒绝', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW); await prepareNutritionPlan(deps.db, 'd', 1, NOW);
  await saveHealthProfile(deps.db, { ...INPUT, weightKg: 81 }, 1, NOW + 1);
  await assert.rejects(confirmNutritionPlan(deps.db, 'd', NOW + 2), /stale/);
  await assert.rejects(saveHealthProfile(deps.db, INPUT, 1, NOW + 2), /stale/);
  assert.equal((await loadPlanningState(deps.db, NOW + 2)).current, null);
}));
test('计划：竞争草稿仅首个确认成功，重复确认旧计划不覆盖新计划', () => envTest(async (env) => {
  const { db } = env.deps; await confirmed(env);
  await prepareNutritionPlan(db, 'a', 1, NOW + 1); await prepareNutritionPlan(db, 'b', 1, NOW + 1);
  const outcomes = await Promise.allSettled([confirmNutritionPlan(db, 'a', NOW + 2), confirmNutritionPlan(db, 'b', NOW + 2)]);
  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1);
  await confirmNutritionPlan(db, 'p1', NOW + 3);
  assert.notEqual((await loadPlanningState(db, NOW + 3)).current?.id, 'p1');
}));
test('计划：不适用或不完整的新档案不删除旧目标，但首页安全隐藏', () => envTest(async (env) => {
  await confirmed(env); const { db } = env.deps;
  await saveHealthProfile(db, { ...INPUT, healthScope: 'special' }, 1, NOW + 1);
  assert.equal((await loadDashboard(db, NOW + 1, 480)).target, null);
  assert.equal((await loadPlanningState(db, NOW + 1)).current?.id, 'p1');
  await saveHealthProfile(db, { ...INPUT, age: null }, 2, NOW + 2);
  assert.equal((await loadDashboard(db, NOW + 2, 480)).target, null);
}));
test('计划：同内容保存不无故增加档案版本或使草稿过期', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW); await prepareNutritionPlan(deps.db, 'd', 1, NOW);
  assert.equal((await saveHealthProfile(deps.db, INPUT, 1, NOW + 1)).revision, 1);
  assert.equal((await confirmNutritionPlan(deps.db, 'd', NOW + 2)).version, 1);
}));
test('计划：损坏的计算快照或被篡改的数值不能确认', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW); await prepareNutritionPlan(deps.db, 'd', 1, NOW);
  await deps.db.runAsync("UPDATE nutrition_plans SET kcal_target=999 WHERE id='d'");
  await assert.rejects(confirmNutritionPlan(deps.db, 'd', NOW), /corrupt/);
  assert.equal((await loadDashboard(deps.db, NOW, 480)).target, null);
}));
test('复核：恰好 28 天到期，之前不到期，长时间未打开仍到期，回拨不提前触发', () => {
  assert.equal(reviewStatus(NOW, NOW + REVIEW_PERIOD_MS - 1).due, false);
  assert.equal(reviewStatus(NOW, NOW + REVIEW_PERIOD_MS).due, true);
  assert.equal(reviewStatus(NOW, NOW + 5 * REVIEW_PERIOD_MS).due, true);
  assert.deepEqual(reviewStatus(NOW, NOW - 1), { dueAt: NOW + REVIEW_PERIOD_MS, due: false, clockReversed: true });
  assert.throws(() => reviewStatus(NaN, NOW));
});
test('复核：重复进入不自动更新，用户保持原目标确认后生成新版本、重置周期', () => envTest(async (env) => {
  const plan = await confirmed(env); const { db } = env.deps; const due = NOW + REVIEW_PERIOD_MS;
  for (let i = 0; i < 3; i++) { const s = await loadPlanningState(db, due); assert.equal(s.review?.due, true); assert.equal(s.current?.version, 1); }
  await prepareNutritionPlan(db, 'keep', 1, due, 'keep');
  assert.equal((await loadPlanningState(db, due)).current?.id, 'p1');
  const kept = await confirmNutritionPlan(db, 'keep', due + 1);
  assert.equal(kept.kcal_target, plan.kcal_target); assert.equal(kept.version, 2); assert.equal(kept.previous_plan_id, plan.id);
  assert.equal((await loadPlanningState(db, due + 1)).review?.due, false);
  assert.equal((await loadPlanningState(db, due + 1)).review?.dueAt, due + 1 + REVIEW_PERIOD_MS);
}));
test('复核：未到期不能保持确认，档案改变需重新计算，时间回拨拒绝写入', () => envTest(async (env) => {
  await confirmed(env); const { db } = env.deps;
  await assert.rejects(prepareNutritionPlan(db, 'early', 1, NOW + 1, 'keep'), /stale/);
  await assert.rejects(saveHealthProfile(db, { ...INPUT, weightKg: 81 }, 1, NOW - 1), /clock/);
  await assert.rejects(prepareNutritionPlan(db, 'past', 1, NOW - 1), /clock/);
  await saveHealthProfile(db, { ...INPUT, weightKg: 81 }, 1, NOW + 1);
  await assert.rejects(prepareNutritionPlan(db, 'changed', 2, NOW + REVIEW_PERIOD_MS, 'keep'), /stale/);
}));
test('计划：已确认目标的时钟回拨不回退到更旧版本目标', () => envTest(async (env) => {
  const { db } = env.deps; await confirmed(env);
  await prepareNutritionPlan(db, 'later', 1, NOW + 100); await confirmNutritionPlan(db, 'later', NOW + 100);
  assert.equal((await loadDashboard(db, NOW + 50, 480)).target, null);
  assert.equal((await loadPlanningState(db, NOW + 50)).review?.clockReversed, true);
}));
test('计划：跨日、关闭重开后，档案/草稿/确认计划/28天状态保留', () => envTest(async (env) => {
  await confirmed(env); await prepareNutritionPlan(env.deps.db, 'draft', 1, NOW + 1);
  const reopened = await openNodeDb(env.dbPath);
  try {
    const state = await loadPlanningState(reopened.db, NOW + REVIEW_PERIOD_MS, { includePlanDetails: true });
    assert.equal(state.profile?.input.weightKg, 80); assert.equal(state.current?.version, 1);
    assert.equal(state.draft?.id, 'draft'); assert.equal(state.review?.due, true);
    assert.equal((await loadDashboard(reopened.db, NOW + 86_400_000, 480)).target?.kcal, 2850);
  } finally { reopened.close(); }
}));
test('计划：不改写既有餐食、食品快照、任务、照片和安全存储', () => envTest(async (env) => {
  const { db } = env.deps; await env.deps.keys.save(TEST_KEY);
  await createMealWithPhotoAndJob(db, { clientOpId: 'o', mealId: 'm', photoId: 'p', jobId: 'j', relativePath: 'photos/p.jpg', sha256: 'a'.repeat(64), byteSize: 10,
    width: 10, height: 10, captureSource: 'camera', capturedAtUtc: NOW, tzOffsetMin: 480, statisticsDate: '2026-10-27', promptVersion: 'test', now: NOW });
  await db.runAsync("INSERT INTO food_items VALUES('f','m',1,'测试','active',100,80,120,5,3,10,'database','test','v1','合成',0,'p','j',0,1)");
  const snapshot = async () => Promise.all(['meals', 'food_items', 'meal_photos', 'ai_jobs'].map((table) => db.getAllAsync(`SELECT * FROM ${table}`)));
  const before = await snapshot(); await confirmed(env);
  assert.deepEqual(await snapshot(), before); assert.equal(await env.deps.keys.load(), TEST_KEY);
}));
test('迁移：真实 SQLite v2→v6 保留原计划/餐食，幂等，无虚构档案或计划', async () => {
  const temp = makeTempDir('health-v2-'); const path = join(temp.dir, 'v2.sqlite');
  try {
    const raw = new DatabaseSync(path); for (const migration of MIGRATIONS.filter((m) => m.version <= 2)) raw.exec(migration.sql);
    raw.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL); INSERT INTO schema_migrations VALUES(1,0),(2,0);
      INSERT INTO nutrition_plans VALUES('old',0,0,2000,100,60,250,'legacy');
      INSERT INTO meals (id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at,deleted_at)
        VALUES('m','o',0,480,'2026-10-26',NULL,'queued',1,0,0,NULL);`); raw.close();
    const upgraded = await openNodeDb(path);
    try {
      assert.equal(await migrate(upgraded.db), MIGRATIONS.length); assert.equal(await migrate(upgraded.db), MIGRATIONS.length);
      assert.equal((await upgraded.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM health_profiles'))?.n, 0);
      assert.equal((await upgraded.db.getFirstAsync<{ n: number }>('SELECT count(*) n FROM nutrition_plans'))?.n, 1);
      assert.equal((await upgraded.db.getFirstAsync<{ id: string }>('SELECT id FROM meals'))?.id, 'm');
      assert.equal((await upgraded.db.getFirstAsync<{ user_description: string | null }>('SELECT user_description FROM meals WHERE id=\'m\''))?.user_description, null);
      assert.equal((await upgraded.db.getFirstAsync<{ kcal_target: number }>("SELECT kcal_target FROM nutrition_plans WHERE id='old'"))?.kcal_target, 2000);
    } finally { upgraded.close(); }
  } finally { temp.cleanup(); }
});

test('计划：确认写入中途失败会回滚，草稿保持未确认', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW); await prepareNutritionPlan(deps.db, 'd', 1, NOW);
  const failing = { ...deps.db, transaction: (task: Parameters<typeof deps.db.transaction>[0]) => deps.db.transaction((tx) => task({ ...tx,
    runAsync: async (sql, params) => { const result = await tx.runAsync(sql, params); if (sql.startsWith('UPDATE nutrition_plans')) throw new Error('simulated disk failure'); return result; },
  })) };
  await assert.rejects(confirmNutritionPlan(failing, 'd', NOW), /disk failure/);
  assert.equal((await loadPlanningState(deps.db, NOW)).current, null);
  assert.equal((await loadPlanningState(deps.db, NOW, { includePlanDetails: true })).draft?.version, null);
}));
test('建档：事务失败不留下半份档案，也不标记引导已完成', () => envTest(async ({ deps }) => {
  const failing = { ...deps.db, transaction: (task: Parameters<typeof deps.db.transaction>[0]) => deps.db.transaction((tx) => task({ ...tx,
    runAsync: async (sql, params) => { if (sql.startsWith('INSERT INTO app_settings')) throw new Error('simulated disk failure'); return tx.runAsync(sql, params); },
  })) };
  await assert.rejects(saveHealthProfile(failing, INPUT, null, NOW), /disk failure/);
  const state = await loadPlanningState(deps.db, NOW); assert.equal(state.profile, null); assert.equal(state.onboardingSeen, false);
}));
test('计划：设备回拨到草稿之前不能确认，但草稿可在时间恢复后确认', () => envTest(async ({ deps }) => {
  await saveHealthProfile(deps.db, INPUT, null, NOW); await prepareNutritionPlan(deps.db, 'd', 1, NOW + 100);
  await assert.rejects(confirmNutritionPlan(deps.db, 'd', NOW + 50), /clock/);
  assert.equal((await confirmNutritionPlan(deps.db, 'd', NOW + 100)).confirmed_at, NOW + 100);
}));

test('首页：即使存在旧版已确认目标，没有健康档案也不展示个人目标', () => envTest(async ({ deps }) => {
  await deps.db.runAsync("INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version) VALUES('legacy',0,0,2000,100,60,250,'legacy')");
  assert.equal((await loadDashboard(deps.db, NOW, 480)).target, null);
}));

// ---- v2 验收用例（数值按 Mifflin–St Jeor × 实际 PAL 独立核对） ----
const F = (v: Partial<HealthInput>): HealthInput => ({ ...INPUT, sex: 'female', ...v });
test('v2 验收：男 30 岁 175 cm 80 kg 中等活动减脂（BMI 26.1）→ 2300', () => {
  const e = estimate({ ...INPUT, heightCm: 175, weightKg: 80, goal: 'lose' });
  assert.equal(e.restingKcal, 1748.75); assert.equal(e.activityFactor, 1.6); assert.equal(e.maintenanceKcal, 2798);
  assert.equal(Math.round(e.bmi * 10) / 10, 26.1); assert.equal(e.bmiBand, 'overweight');
  assert.equal(e.kcal, 2300); assert.equal(e.goalDeltaKcal, -498); assert.equal(e.expectedWeeklyChangeKg, -0.45);
  assert.deepEqual(e.safetyAdjustments, []); assert.equal(e.methodVersion, 'mifflin-pal-amdr-v2');
  assert.match(e.goalNote, /WS\/T 428—2013/); assert.match(e.goalNote, /超重/); assert.match(e.goalNote, /最多约 500 kcal/);
  assert.doesNotMatch(e.goalNote, /咨询专业人员|安全下限/);
});
test('v2 验收：女 28 岁 162 cm 58 kg 中等活动，减脂 → 1770，增重 → 2370', () => {
  const lose = estimate(F({ age: 28, heightCm: 162, weightKg: 58, goal: 'lose' }));
  assert.equal(lose.restingKcal, 1291.5); assert.equal(lose.maintenanceKcal, 2066.4); assert.equal(lose.bmiBand, 'normal');
  assert.equal(lose.kcal, 1770); assert.deepEqual(lose.safetyAdjustments, []);
  assert.equal(lose.goalNote, '你的 BMI 处于中国成人正常范围。已按温和缺口估算：每日最多约 300 kcal（不超过维持量的 15%），预计每周约减 0.2–0.3 kg。体重接近 BMI 18.5 时请改为健康维持。');
  const gain = estimate(F({ age: 28, heightCm: 162, weightKg: 58, goal: 'gain' }));
  assert.equal(gain.kcal, 2370); assert.equal(Math.round(gain.goalDeltaKcal * 10) / 10, 303.6); assert.deepEqual(gain.safetyAdjustments, []);
});
test('v2 验收：女 60 岁 150 cm 55 kg 久坐减脂 → 1200，触发 kcal_floor', () => {
  const e = estimate(F({ age: 60, heightCm: 150, weightKg: 55, activity: 'sedentary', goal: 'lose' }));
  assert.equal(e.restingKcal, 1026.5); assert.equal(e.activityFactor, 1.4); assert.ok(Math.abs(e.maintenanceKcal - 1437.1) < 1e-9);
  assert.equal(e.bmiBand, 'overweight'); assert.equal(e.kcal, 1200); assert.deepEqual(e.safetyAdjustments, ['kcal_floor']);
  assert.match(e.goalNote, /已按安全下限调整，实际缺口约 237 kcal\/天/);
});
test('v2 验收：BMI 24.49 减脂必须生成（男 30 岁 175 cm 75 kg）', () => {
  const e = estimate({ ...INPUT, heightCm: 175, weightKg: 75, goal: 'lose' });
  assert.equal(Math.round(e.bmi * 100) / 100, 24.49); assert.equal(e.bmiBand, 'overweight');
  assert.equal(e.maintenanceKcal, 2718); assert.equal(e.kcal, 2220); assert.match(e.goalNote, /超重/);
});
test('v2 验收：BMI 24.0 增重不生成，文案按 WS/T 428—2013；BMI 23.9 增重 = TDEE+300', () => {
  const at24 = assessHealth(F({ heightCm: 150, weightKg: 54, goal: 'gain' }));
  assert.equal(54 / 1.5 ** 2, 24); assert.equal(at24.kind, 'unsupported');
  assert.deepEqual(at24.reasons, ['按《成人体重判定》（WS/T 428—2013），BMI 达到 24.0 已属超重，本版本不生成增重热量盈余；建议选择健康维持，或咨询专业人员评估增肌方案。']);
  const e = estimate(F({ heightCm: 150, weightKg: 53.775, goal: 'gain' }));
  assert.equal(Math.round(e.bmi * 10) / 10, 23.9); assert.ok(e.bmi < 24);
  assert.equal(e.kcal, Math.round((e.maintenanceKcal + 300) / 10) * 10);
});
test('v2：肥胖档文案另加咨询建议；BMI 投影保护记 bmi_floor；保护后无缺口提示维持', () => {
  const obese = estimate(F({ age: 35, heightCm: 160, weightKg: 75, activity: 'sedentary', goal: 'lose' }));
  assert.equal(obese.bmiBand, 'obese'); assert.equal(obese.kcal, 1590); assert.match(obese.goalNote, /肥胖/); assert.match(obese.goalNote, /建议同时咨询专业人员/);
  const near = estimate(F({ heightCm: 160, weightKg: 47.9, activity: 'sedentary', goal: 'lose' }));
  assert.deepEqual(near.safetyAdjustments, ['bmi_floor']); assert.equal(near.kcal, 1490);
  assert.ok(47.9 + near.goalDeltaKcal * 28 / 7700 >= 18.5 * 1.6 ** 2); // 28 天投影不低于 BMI 18.5
  assert.match(near.goalNote, /已按安全下限调整，实际缺口约 145 kcal\/天/);
  const blocked = assessHealth(F({ heightCm: 160, weightKg: 47.5, goal: 'lose' }));
  assert.equal(blocked.kind, 'unsupported'); assert.match(blocked.reasons[0]!, /建议选择健康维持/);
  for (const r of [assessHealth({ ...INPUT, goal: 'lose' }), assessHealth(F({ age: 28, heightCm: 162, weightKg: 58, goal: 'lose' }))]) {
    assert.ok(r.reasons.every((x) => !x.includes('BMI 小于 25')));
  }
});

// ---- v1 历史计划兼容 ----
/** 独立复刻 v1（0.9/1.1 系数）当时写入的 calculation_json，用于模拟升级前的真实存量数据。 */
function v1Snapshot(input: HealthInput) {
  const restingKcal = 10 * input.weightKg! + 6.25 * input.heightCm! - 5 * input.age! + (input.sex === 'male' ? 5 : -161);
  const activityFactor = ACTIVITIES[input.activity!]; const maintenanceKcal = restingKcal * activityFactor;
  const goalFactor = input.goal === 'lose' ? 0.9 : input.goal === 'gain' ? 1.1 : 1;
  const kcal = Math.round(maintenanceKcal * goalFactor / 10) * 10; const r1 = (v: number) => Math.round(v * 10) / 10;
  return { methodVersion: LEGACY_METHOD_VERSION_V1, input: { ...input }, restingKcal, activityFactor, maintenanceKcal, goalFactor,
    kcal, protein: r1(kcal * 0.2 / 4), fat: r1(kcal * 0.3 / 9), carbs: r1(kcal * 0.5 / 4) };
}
async function seedV1(db: Awaited<ReturnType<typeof makeEnv>>['deps']['db'], input: HealthInput, at = NOW) {
  const profile = await saveHealthProfile(db, input, null, at); const snap = v1Snapshot(input);
  await db.runAsync(`INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version,
    profile_revision,input_json,calculation_json,version,previous_plan_id,created_at,confirmation_kind) VALUES('v1',?,?,?,?,?,?,?,?,?,?,1,NULL,?,'new')`,
  [at, at, snap.kcal, snap.protein, snap.fat, snap.carbs, LEGACY_METHOD_VERSION_V1, profile.revision, JSON.stringify(input), JSON.stringify(snap), at]);
  return { profile, snap };
}
const rowV1 = (db: Awaited<ReturnType<typeof makeEnv>>['deps']['db']) => db.getFirstAsync<Record<string, unknown>>("SELECT * FROM nutrition_plans WHERE id='v1'");
test('v1 兼容：历史计划按旧快照读取，不重算、不报 corrupt、不改写数据库', () => envTest(async ({ deps }) => {
  const lose = { ...INPUT, weightKg: 90, goal: 'lose' as const };
  const { snap } = await seedV1(deps.db, lose); const before = await rowV1(deps.db);
  const state = await loadPlanningState(deps.db, NOW + 1);
  assert.equal(state.current?.id, 'v1');
  const e = estimateFromPlan(state.current!);
  assert.deepEqual(e, snap); assert.equal(e.goalFactor, 0.9); assert.equal(e.methodVersion, LEGACY_METHOD_VERSION_V1);
  assert.notEqual(e.kcal, estimate(lose).kcal); // v2 结果不同，但旧目标保持原值
  assert.equal((await loadDashboard(deps.db, NOW + 1, 480)).target?.kcal, snap.kcal);
  assert.deepEqual(await rowV1(deps.db), before);
}));
test('合并多设备计划后按确认时间选目标，序号不会压过较新的有效计划', () => envTest(async ({ deps }) => {
  await seedV1(deps.db, INPUT);
  await deps.db.runAsync(`INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version,version)
    VALUES('older-high-version',?,?,1700,100,50,230,'test',9),
          ('newer-same-version',?,?,2100,100,50,250,'test',1)`, [NOW - 1, NOW - 1, NOW + 1, NOW + 1]);
  const state = await loadPlanningState(deps.db, NOW + 2, { includePlanDetails: true });
  assert.deepEqual(state.history.map(plan => plan.id), ['newer-same-version', 'v1', 'older-high-version']);
  assert.equal(state.current?.id, 'newer-same-version');
  assert.equal((await loadDashboard(deps.db, NOW + 2, 480)).target?.kcal, 2100);
}));
test('v1 兼容：到期「保持原目标」可预览并确认，数值不变，仍标 v1，旧行不改写', () => envTest(async ({ deps }) => {
  const { profile, snap } = await seedV1(deps.db, INPUT); const before = await rowV1(deps.db); const due = NOW + REVIEW_PERIOD_MS;
  assert.equal((await loadPlanningState(deps.db, due)).review?.due, true);
  const draft = await prepareNutritionPlan(deps.db, 'keep', profile.revision, due, 'keep');
  assert.equal(draft.method_version, LEGACY_METHOD_VERSION_V1); assert.equal(draft.calculation_json, JSON.stringify(snap));
  assert.deepEqual(estimateFromPlan(draft), snap);
  const kept = await confirmNutritionPlan(deps.db, 'keep', due + 1);
  assert.equal(kept.kcal_target, snap.kcal); assert.equal(kept.version, 2); assert.equal(kept.previous_plan_id, 'v1');
  assert.equal((await loadDashboard(deps.db, due + 1, 480)).target?.kcal, snap.kcal);
  assert.equal((await loadPlanningState(deps.db, due + 1)).review?.due, false);
  assert.deepEqual(await rowV1(deps.db), before);
}));
test('v1 兼容：重新计算的新计划写 v2；v1 数值被篡改或版本未知仍判 corrupt', () => envTest(async ({ deps }) => {
  const { profile } = await seedV1(deps.db, INPUT);
  const next = await prepareNutritionPlan(deps.db, 'new', profile.revision, NOW + 1);
  assert.equal(next.method_version, METHOD_VERSION); assert.equal(METHOD_VERSION, 'mifflin-pal-amdr-v2');
  assert.equal(JSON.parse(next.calculation_json!).methodVersion, METHOD_VERSION);
  assert.equal((await confirmNutritionPlan(deps.db, 'new', NOW + 2)).version, 2);
  const v1 = (await deps.db.getFirstAsync<Parameters<typeof estimateFromPlan>[0]>("SELECT * FROM nutrition_plans WHERE id='v1'"))!;
  assert.throws(() => estimateFromPlan({ ...v1, kcal_target: v1.kcal_target + 10 }), /corrupt/);
  assert.throws(() => estimateFromPlan({ ...v1, calculation_json: '{"kcal":1}' }), /corrupt/);
  assert.throws(() => estimateFromPlan({ ...v1, method_version: 'mifflin-pal-amdr-v0' }), /corrupt/);
  assert.throws(() => estimateFromPlan({ ...v1, method_version: METHOD_VERSION }), /corrupt/);
}));
test('v1 兼容：v1 时 BMI 24–<25 的增重目标，v2 下不再允许「保持原目标」生成新盈余版本，但旧计划照常读取', () => envTest(async ({ deps }) => {
  const gain = { ...INPUT, weightKg: 79, goal: 'gain' as const }; // 180 cm，BMI 24.38
  const { profile, snap } = await seedV1(deps.db, gain);
  assert.deepEqual(estimateFromPlan((await loadPlanningState(deps.db, NOW)).current!), snap);
  await assert.rejects(prepareNutritionPlan(deps.db, 'keep', profile.revision, NOW + REVIEW_PERIOD_MS, 'keep'), /unsupported/);
}));
