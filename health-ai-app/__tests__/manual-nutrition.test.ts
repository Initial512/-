import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { estimateManualFood, readManualFood } from '../src/domain/meals/manualNutrition.ts';
import { estimateRecognizedMeal } from '../src/domain/recognition/portionValidation.ts';
import { parseFoodRecognition } from '../src/infrastructure/deepseek/foodRecognition.ts';
import { loadDashboard } from '../src/infrastructure/persistence/dashboardRepository.ts';
import { saveFoodCorrection, setFoodIntake } from '../src/infrastructure/persistence/mealRepository.ts';
import { migrate, MIGRATIONS } from '../src/infrastructure/persistence/migrations.ts';
import { makeTempDir, openNodeDb, VALID_RECOGNITION } from './helpers/nodeAdapters.ts';

test('参考及单位换算，未知食物和无法换算的单位不猜测', () => {
  assert.equal(estimateManualFood('米饭', '1 碗')?.nutrients.kcal, 195);
  assert.equal(estimateManualFood('Rice', '1 bowl')?.nutrients.kcal, 195);
  assert.equal(estimateManualFood('白飯', '半碗')?.nutrients.kcal, 97.5);
  assert.equal(estimateManualFood('苹果', '1 个')?.grams, 182);
  assert.equal(estimateManualFood('苹果', '0.1 kg')?.nutrients.kcal, 52);
  assert.deepEqual(readManualFood('苹果 1 个', ''), { name: '苹果', portion: '1 个' });
  assert.equal(estimateManualFood('米饭', '1 袋'), null);
  assert.equal(estimateManualFood('米饭', '0 g'), null);
  assert.equal(estimateManualFood('无参考的自制拼盘', '100 g'), null);
});

test('未匹配本地参考的 AI 估算可计入，完整宏量可推导热量', () => {
  const raw = JSON.parse(VALID_RECOGNITION);
  const item = raw.food_items[0];
  Object.assign(item, { display_name: '自制混合饭', kcal: null, protein_g: 5, fat_g: 2, carbs_g: 18 });
  const parsed = parseFoodRecognition(JSON.stringify(raw));
  assert.ok(parsed.ok);
  const food = estimateRecognizedMeal(parsed.value).food_items[0];
  assert.equal(food?.kcal, 110);
  assert.equal(food.nutrition_reference, undefined);
});

test('v12 的旧更正按自身依据补算，份量和合计持久化，SQLite 文件间隔离', async () => {
  const tmp = makeTempDir('qingshi-manual-nutrition-');
  try {
    const path = join(tmp.dir, 'legacy.sqlite');
    const raw = new DatabaseSync(path);
    for (const migration of MIGRATIONS.filter(m => m.version <= 5)) raw.exec(migration.sql);
    raw.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
      INSERT INTO schema_migrations VALUES (12,0);
      INSERT INTO meals (id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,revision,created_at,updated_at)
        VALUES ('m','op',0,480,'2026-11-18','completed',2,0,0);
      INSERT INTO food_items (id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
        source_kind,source_ref,source_version,uncertainty_notes,updated_at)
        VALUES ('egg','m',2,'煎蛋','deleted',90,90,90,6,6,3,'ai_fallback','ai','v1','[]',0),
          ('vegetable','m',2,'青菜','active',50,50,50,3,2,5,'ai_fallback','ai','v1','[]',0);`);
    for (const migration of MIGRATIONS.filter(m => m.version > 5 && m.version <= 12)) raw.exec(migration.sql);
    raw.exec("INSERT INTO meal_food_corrections VALUES ('rice','m','egg','Rice','1 bowl',1);");
    raw.close();
    const open = await openNodeDb(path);
    const date = '2026-11-18';
    const load = (db: typeof open.db) => loadDashboard(db, 0, 480, date);
    try {
      assert.equal(await migrate(open.db), MIGRATIONS.length);
      assert.equal((await load(open.db)).total?.kcal, 245);
      await setFoodIntake(open.db, 'm', 'rice', 0.5, 1);
      await saveFoodCorrection(open.db, 'm', 'apple', { foodId: null, name: '苹果 1 个', portion: '' }, 2);
    } finally { open.close(); }

    const reopened = await openNodeDb(path);
    try {
      assert.equal(await migrate(reopened.db), MIGRATIONS.length);
      const data = await load(reopened.db);
      assert.equal(data.total?.kcal.toFixed(2), '242.14');
      assert.deepEqual(data.total, data.meals[0]?.nutrition);
      assert.deepEqual(data.meals[0]?.names, ['青菜', 'Rice', '苹果']);
      assert.equal(data.incompleteCount, 0);
      await saveFoodCorrection(reopened.db, 'm', 'unused', { foodId: null, existingId: 'apple', name: null, portion: '' }, 3);
      assert.equal((await load(reopened.db)).total?.kcal, 147.5);
    } finally { reopened.close(); }
    const other = await openNodeDb(join(tmp.dir, 'other-account.sqlite'));
    try {
      await migrate(other.db);
      assert.equal((await load(other.db)).meals.length, 0);
    } finally { other.close(); }
  } finally { tmp.cleanup(); }
});
