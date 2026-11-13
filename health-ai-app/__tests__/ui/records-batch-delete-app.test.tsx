import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import App from '../../App.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { createAppDeps } from '../../src/bootstrap/composition.ts';
import { deleteMeals } from '../../src/application/keyAndMaintenance.ts';
import { loadLocalSnapshot } from '../../src/application/homeSnapshot.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { makeEnv, writeFakePhoto, type TestEnv } from '../helpers/nodeAdapters.ts';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }), getNetworkStateAsync: async () => ({ isConnected: false }) }));
jest.mock('../../src/bootstrap/composition.ts', () => ({ createAppDeps: jest.fn() }));
// No queue run and no network: these tests never reach DeepSeek.
jest.mock('../../src/application/jobRunner.ts', () => ({ abortMealJobs: jest.fn(), isQueueRunActive: () => false, runPendingJobs: jest.fn(async () => ({ processed: 0 })) }));
jest.mock('../../src/application/keyAndMaintenance.ts', () => {
  const actual = jest.requireActual<typeof import('../../src/application/keyAndMaintenance.ts')>('../../src/application/keyAndMaintenance.ts');
  return { ...actual, deleteMeals: jest.fn(actual.deleteMeals) };
});
jest.mock('../../src/application/homeSnapshot.ts', () => {
  const actual = jest.requireActual<typeof import('../../src/application/homeSnapshot.ts')>('../../src/application/homeSnapshot.ts');
  return { ...actual, loadLocalSnapshot: jest.fn(actual.loadLocalSnapshot) };
});
jest.mock('../../src/features/nativeTest/NativeTestScreen.tsx', () => ({ NativeTestScreen: () => null }));
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: object }).default);
jest.mock('../../src/features/records/RecordsScreen.tsx', () => ({ ...jest.requireActual<object>('../../src/features/records/RecordsScreen.tsx'), RecordsScreen: jest.fn(() => null) }));
jest.mock('../../src/features/dashboard/MoonlightHome.tsx', () => ({ MoonlightHome: jest.fn(() => null) }));
jest.mock('../../src/features/meals/MealResultScreen.tsx', () => ({ MealResultScreen: jest.fn(() => null) }));
jest.mock('../../src/features/meals/MealCameraScreen.tsx', () => ({ MealCameraScreen: jest.fn(() => null) }));

const realDelete = jest.requireActual<typeof import('../../src/application/keyAndMaintenance.ts')>('../../src/application/keyAndMaintenance.ts').deleteMeals;
let env: TestEnv;
let ids: string[];
const home = () => jest.mocked(MoonlightHome).mock.calls.at(-1)![0];
const records = () => jest.mocked(RecordsScreen).mock.calls.at(-1)![0];
const today = '2026-10-26';
const homeMealIds = () => { const s = home().state; return s.kind === 'ready' ? s.data.meals.map(m => m.id) : null; };
const listIds = () => records().data?.meals.map(m => m.id) ?? null;

beforeEach(async () => {
  env = await makeEnv();
  jest.mocked(deleteMeals).mockImplementation(realDelete);
  const photo = await writeFakePhoto(env.srcDir, 'synthetic-batch.jpg');
  ids = [];
  for (const op of ['a', 'b', 'c']) {
    ids.push((await submitPhoto(env.deps, { clientOpId: op, sourceUri: photo, captureSource: 'camera', width: 10, height: 10, capturedAtUtc: null })).mealId);
    env.clock.t += 60_000;
  }
  jest.mocked(createAppDeps).mockResolvedValue(env.deps);
});
afterEach(() => env.cleanup());

async function openRecords() {
  await render(<App />);
  await waitFor(() => expect(homeMealIds()).toHaveLength(3));
  await act(async () => home().onRecords());
  await waitFor(() => expect(listIds()).toHaveLength(3));
  expect(records().onDeleteMeals).toBeDefined();
}
const photoPaths = (mealId: string) => env.deps.db.getAllAsync<{ relative_path: string }>('SELECT relative_path FROM meal_photos WHERE meal_id=?', [mealId]);
const mealRow = (mealId: string) => env.deps.db.getFirstAsync<{ deleted_at: number | null; status: string }>('SELECT deleted_at, status FROM meals WHERE id=?', [mealId]);
const jobStates = (mealId: string) => env.deps.db.getAllAsync<{ state: string }>('SELECT state FROM ai_jobs WHERE meal_id=?', [mealId]);

test('confirmed batch delete soft-deletes each selected meal in one deleteMeals call and refreshes home, list and calendars', async () => {
  const [a, b, c] = ids as [string, string, string];
  const pathsA = await photoPaths(a); const pathsB = await photoPaths(b); const pathsC = await photoPaths(c);
  expect(await env.deps.files.exists(pathsA[0]!.relative_path)).toBe(true);
  await openRecords();
  expect(home().recordDates).toContain(today);
  expect(records().recordDates).toContain(today);

  const snapshotsBefore = jest.mocked(loadLocalSnapshot).mock.calls.length;
  let failed: string[] = ['unset'];
  await act(async () => { failed = await records().onDeleteMeals!([a, b]); });
  // The batch path itself re-reads the home snapshot (home stats + home calendar dates).
  expect(jest.mocked(loadLocalSnapshot).mock.calls.length).toBeGreaterThan(snapshotsBefore);
  expect(failed).toEqual([]);
  expect(jest.mocked(deleteMeals).mock.calls.map(call => call[1])).toEqual([[a, b]]);

  for (const id of [a, b]) {
    expect((await mealRow(id))?.deleted_at).not.toBeNull();
    expect((await jobStates(id)).every(j => j.state === 'cancelled')).toBe(true);
  }
  for (const p of [...pathsA, ...pathsB]) expect(await env.deps.files.exists(p.relative_path)).toBe(false);
  expect((await mealRow(c))?.deleted_at).toBeNull();
  expect((await jobStates(c)).some(j => j.state === 'cancelled')).toBe(false);
  expect(await env.deps.files.exists(pathsC[0]!.relative_path)).toBe(true);

  await waitFor(() => expect(listIds()).toEqual([c]));
  expect(env.calls).toHaveLength(0);
  // 删除成功后不再弹底部提示条。
  expect(screen.queryByText(/已删除/)).toBeNull();

  // Deleting the last meal of the day removes the date marker from the records calendar ...
  await act(async () => { await records().onDeleteMeals!([c]); });
  await waitFor(() => expect(records().recordDates).not.toContain(today));
  expect(listIds()).toEqual([]);
  // ... and from the home stats / calendar once home is shown again.
  await act(async () => records().onBack());
  await waitFor(() => expect(homeMealIds()).toEqual([]));
  expect(home().recordDates).not.toContain(today);
});

test('one failing meal does not stop the rest and is reported back for retry', async () => {
  const [a, b, c] = ids as [string, string, string];
  // 只让 b 的软删除事务失败：其余照常提交，b 原样保留并报告回界面。
  await env.deps.db.execAsync(`CREATE TRIGGER fail_one_delete BEFORE UPDATE OF deleted_at ON meals WHEN NEW.id='${b}' BEGIN SELECT RAISE(ABORT,'synthetic disk error'); END`);
  await openRecords();
  let failed: string[] = [];
  await act(async () => { failed = await records().onDeleteMeals!([a, b, c]); });
  expect(failed).toEqual([b]);
  expect((await mealRow(a))?.deleted_at).not.toBeNull();
  expect((await mealRow(c))?.deleted_at).not.toBeNull();
  expect((await mealRow(b))?.deleted_at).toBeNull();
  await waitFor(() => expect(listIds()).toEqual([b]));
  // 部分失败：没有成功条数的提示条；失败提示由饮食页自己在多选底栏上方用红字显示。
  expect(screen.queryByText(/已删除/)).toBeNull();
  await act(async () => records().onBack());
  await waitFor(() => expect(homeMealIds()).toEqual([b]));
});

test('single delete from the detail page closes it without a bottom toast', async () => {
  const [a] = ids as [string];
  await openRecords();
  await act(async () => records().onOpenMeal(a));
  await waitFor(() => expect(jest.mocked(MealResultScreen).mock.calls.at(-1)?.[0].record?.meal_id).toBe(a));
  let ok = false;
  await act(async () => { ok = await jest.mocked(MealResultScreen).mock.calls.at(-1)![0].onConfirmDelete(); });
  expect(ok).toBe(true);
  expect((await mealRow(a))?.deleted_at).not.toBeNull();
  await waitFor(() => expect(listIds()).toHaveLength(2));
  expect(screen.queryByText(/已删除/)).toBeNull();
});

test('a deleted meal that is open in the detail page is closed like single delete', async () => {
  const [a] = ids as [string];
  await openRecords();
  const deleteFromRecords = records().onDeleteMeals!;
  await act(async () => records().onOpenMeal(a));
  await waitFor(() => expect(jest.mocked(MealResultScreen).mock.calls.at(-1)?.[0].record?.meal_id).toBe(a));
  const recordsRenders = jest.mocked(RecordsScreen).mock.calls.length;
  await act(async () => { await deleteFromRecords([a]); });
  await waitFor(() => expect(jest.mocked(RecordsScreen).mock.calls.length).toBeGreaterThan(recordsRenders));
  expect((await mealRow(a))?.deleted_at).not.toBeNull();
  await waitFor(() => expect(listIds()).toHaveLength(2));
});
