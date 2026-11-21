import { expect, test } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { useLocalSnapshot } from '../../src/app/useLocalSnapshot.ts';
import { saveHealthProfile } from '../../src/infrastructure/persistence/healthRepository.ts';
import { TEST_KEY, makeEnv, writeFakePhoto } from '../helpers/nodeAdapters.ts';

test('重复刷新保留未变化的日期与 Key 引用，真实变更照常发布', async () => {
  const env = await makeEnv();
  try {
    const { result, unmount } = await renderHook(() => useLocalSnapshot());
    try {
      await act(async () => result.current.refresh(env.deps));
      const initial = result.current.data;
      expect(initial.dashboard.kind).toBe('ready');
      expect(initial.keyState.kind).toBe('none');
      await act(async () => result.current.refresh(env.deps));
      expect(result.current.data.homeRecordDates).toBe(initial.homeRecordDates);
      expect(result.current.data.dateFloorSources).toBe(initial.dateFloorSources);
      expect(result.current.data.keyState).toBe(initial.keyState);

      await env.deps.keys.save(TEST_KEY);
      await env.deps.keys.markVerified(env.clock.t);
      await saveHealthProfile(env.deps.db, {
        age: 30, heightCm: 170, weightKg: 70, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general',
      }, null, env.clock.t);
      await submitPhoto(env.deps, {
        clientOpId: 'new-record', sourceUri: await writeFakePhoto(env.srcDir, 'new-record.jpg'),
        captureSource: 'library', width: 10, height: 10,
      });
      await act(async () => result.current.refresh(env.deps));
      expect(result.current.data.keyState.kind).toBe('verified');
      expect(result.current.data.homeRecordDates).toHaveLength(1);
      expect(result.current.data.dateFloorSources).toContain(env.clock.t);
      const floor = result.current.data.dateFloorSources;
      const { dashboard } = result.current.data;
      expect(dashboard.kind === 'ready' && dashboard.data.meals.length).toBe(1);
      await act(async () => result.current.refresh(env.deps));
      expect(result.current.data.dateFloorSources).toBe(floor);
    } finally {
      await unmount();
    }
  } finally {
    env.cleanup();
  }
});
