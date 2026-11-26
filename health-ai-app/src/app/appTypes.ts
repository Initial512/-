import type { AppDeps } from '../application/deps.ts';
import type { MealDetailView } from '../application/mealDetail.ts';
import type { KeyStatusKind } from '../application/keySetup.ts';
import type { SubmitPhotoInput } from '../application/submitPhoto.ts';
import type { DashboardMeal } from '../domain/dashboard/dashboard.ts';
import type { ExcludedFood } from '../domain/recognition/foodRecognition.ts';
import type { MealPhoto, pendingAppend } from '../infrastructure/persistence/appendPhotoRepository.ts';
import type { MealListRow } from '../infrastructure/persistence/mealRepository.ts';
import type { pendingReplace } from '../infrastructure/persistence/replacePhotoRepository.ts';

/** mealId：给已有餐食添加照片；retakeOf：重新拍摄时被替代的未识别记录（新记录保存成功后才处理）。 */
export type Pending = { input: SubmitPhotoInput; source: 'camera' | 'library'; from: 'home' | 'records' | 'internal'; mealId?: string; retakeOf?: string; backfilledAt?: string; recordsTargetDate?: string };
/** 一次快照读取的参数：includePicker=false 表示心跳的轻量模式，不读日历/补记下限那两项。 */
export type SnapshotRequest = { deps: AppDeps; forDate: string; includePicker: boolean; includeKey: boolean };
export type Detail = { replacement: Awaited<ReturnType<typeof pendingReplace>>; retake?: MealDetailView['retake']; photos: MealPhoto[]; pendingAppend: Awaited<ReturnType<typeof pendingAppend>>; mealId: string; meal: DashboardMeal | null; record: MealListRow | null; photoCount: number; consentMatches: boolean; historicalExcluded: ExcludedFood[] };
export type KeyState = { kind: KeyStatusKind | 'loading' | 'error'; hasKey: boolean | null; pauseReason: string | null };
