import type { FoodCorrection } from '../domain/meals/manualNutrition.ts';
import type { IntakePortion } from '../domain/meals/intakePortion.ts';
/**
 * 用例：餐食编辑（日期 / 餐次）与编辑后的记录视图。
 * 日期下限、今天与页面状态仍由路由层计算；这里只接收已算好的参数。
 */
import type { MealDateEditInput } from '../domain/time/mealDateEdit.ts';
import type { DashboardMeal } from '../domain/dashboard/dashboard.ts';
import { loadDashboardMeal } from '../infrastructure/persistence/dashboardRepository.ts';
import { canDiscardForRetake as canDiscardForRetakeQuery, findMealRecord, saveFoodCorrection, setFoodIntake, setMealType, setPhotoIntake, updateMealDate, type MealListRow } from '../infrastructure/persistence/mealRepository.ts';
import { createDatabaseScope, type SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';

type MealDateUpdate = Omit<MealDateEditInput, 'capturedAtUtc' | 'tzOffsetMin' | 'now'>;
export type MealDateInput = MealDateUpdate & { mealId: string };
type MealSlot = Parameters<typeof setMealType>[2];

export interface MealEditingDeps {
  db: SqlDatabaseSource;
  now: () => number;
  tzOffsetMin: () => number;
}

export interface MealRecordView {
  record: MealListRow | null;
  meal: DashboardMeal | null;
}

export interface MealEditing {
  updateIntake(input: { mealId: string; foodId: string; ratio: IntakePortion }): Promise<void>;
  updatePhotoIntake(input: { mealId: string; photoId: string | null; ratio: IntakePortion }): Promise<void>;
  correctFood(mealId: string, id: string, correction: FoodCorrection): Promise<void>;
  updateDate(input: MealDateInput): Promise<void>;
  updateType(input: { mealId: string; slot: MealSlot }): Promise<void>;
  readRecord(mealId: string): Promise<MealListRow | null>;
  canDiscardForRetake(mealId: string): Promise<boolean>;
  readRecordView(mealId: string): Promise<MealRecordView>;
}

export function createMealEditing(deps: MealEditingDeps): MealEditing {
  const db = createDatabaseScope(deps.db);
  const readRecord = (mealId: string) => findMealRecord(db, mealId);
  return {
    updateIntake: ({ mealId, foodId, ratio }) => setFoodIntake(db, mealId, foodId, ratio, deps.now()),
    updatePhotoIntake: ({ mealId, photoId, ratio }) => setPhotoIntake(db, mealId, photoId, ratio, deps.now()),
    correctFood: (mealId, id, correction) => saveFoodCorrection(db, mealId, id, correction, deps.now()),
    updateDate: ({ mealId, ...input }) => updateMealDate(db, mealId, { ...input, now: deps.now() }),
    updateType: (input) => setMealType(db, input.mealId, input.slot, deps.now()),
    readRecord,
    canDiscardForRetake: (mealId) => canDiscardForRetakeQuery(db, mealId),
    async readRecordView(mealId) {
      const record = await readRecord(mealId);
      return { record, meal: record ? await loadDashboardMeal(db, record.statistics_date, mealId) : null };
    },
  };
}
