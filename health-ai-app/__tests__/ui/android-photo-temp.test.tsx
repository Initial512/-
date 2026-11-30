import { expect, jest, test } from '@jest/globals';
import { Platform } from 'react-native';
import { photoTempModule, type PhotoTempRecoveryStats } from '../../modules/photo-temp/index.ts';
import { getAndroidPhotoTemp, recoverAndroidPhotoTemp } from '../../src/infrastructure/photos/androidPhotoTemp.ts';

jest.mock('../../modules/photo-temp/index.ts', () => ({
  photoTempModule: {
    initialize: jest.fn(),
    pickImages: jest.fn(),
    saveImageRef: jest.fn(),
    recoverStaleSessions: jest.fn(),
  },
}));

test('first Android photo operation proceeds during startup recovery and recovery can be retried', async () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  const native = jest.mocked(photoTempModule!);
  const stats: PhotoTempRecoveryStats = {
    sessionsScanned: 0, staleSessionsRemoved: 0, activeSessionsSkipped: 0, unknownEntriesSkipped: 0,
    partFilesRemoved: 0, completeFilesRemoved: 0, bytesRemoved: 0, failures: 0,
  };
  let finishRecovery!: (stats: PhotoTempRecoveryStats) => void;
  native.recoverStaleSessions
    .mockReturnValueOnce(new Promise(resolve => { finishRecovery = resolve; }))
    .mockResolvedValueOnce(stats);
  native.initialize.mockResolvedValue({ sessionId: 'session', created: true, reused: false, recovery: stats });
  native.pickImages.mockResolvedValue([]);

  try {
    const maintenance = recoverAndroidPhotoTemp();
    expect(native.recoverStaleSessions).toHaveBeenCalledTimes(1);
    expect(native.initialize).not.toHaveBeenCalled();
    await expect((await getAndroidPhotoTemp()).pickImages(1)).resolves.toEqual([]);
    await expect(getAndroidPhotoTemp()).resolves.toBe(native);
    expect(native.initialize).toHaveBeenCalledTimes(1);

    finishRecovery({ ...stats, failures: 1 });
    await expect(maintenance).rejects.toThrow('temporary_cache_cleanup_failed');
    await expect(recoverAndroidPhotoTemp()).resolves.toBeUndefined();
    expect(native.recoverStaleSessions).toHaveBeenCalledTimes(2);
  } finally {
    finishRecovery(stats);
    Platform.OS = os;
  }
});
