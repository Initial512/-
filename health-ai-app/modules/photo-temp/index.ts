import { requireOptionalNativeModule } from 'expo-modules-core';
import type { SharedRef } from 'expo-modules-core/types';

export type PhotoTempRecoveryStats = {
  sessionsScanned: number;
  staleSessionsRemoved: number;
  activeSessionsSkipped: number;
  unknownEntriesSkipped: number;
  partFilesRemoved: number;
  completeFilesRemoved: number;
  bytesRemoved: number;
  failures: number;
};

export type PhotoTempInitializeResult = {
  sessionId: string;
  created: boolean;
  reused: boolean;
  /** Legacy counters are zero on initialization. Read actual stats from recoverStaleSessions(). */
  recovery: PhotoTempRecoveryStats;
};

export type PhotoTempSaveOptions = {
  quality?: number;
  previewMaxShortEdge?: number;
  previewMaxLongEdge?: number;
  previewQuality?: number;
};

export type PhotoTempSaveResult = {
  fileId: string;
  uri: string;
  width: number;
  height: number;
  byteSize: number;
  sessionId: string;
  format: 'jpg';
  qualityPercent: number;
  previewUri?: string;
  previewWidth?: number;
  previewHeight?: number;
  previewByteSize?: number;
};

export type PhotoTempReleaseResult = {
  fileId: string;
  deleted: boolean;
  status: string;
};

export type PhotoTempDebugWindow = 'A' | 'B' | 'C';

export type PhotoTempNativeModule = {
  initialize(): Promise<PhotoTempInitializeResult>;
  savePictureRef(
    pictureRef: SharedRef<'image'>,
    options?: PhotoTempSaveOptions
  ): Promise<PhotoTempSaveResult>;
  saveImageRef(imageRef: SharedRef<'image'>, options?: PhotoTempSaveOptions): Promise<PhotoTempSaveResult>;
  pickImages(limit: number): Promise<(Omit<PhotoTempSaveResult, 'format' | 'qualityPercent'> & {
    exif?: { DateTimeOriginal?: string; OffsetTimeOriginal?: string };
  })[]>;
  promoteJpeg(fileId: string, name: string): Promise<void>;
  release(fileId: string): Promise<PhotoTempReleaseResult>;
  staleCacheBytes?(): Promise<number>;
  recoverStaleSessions(): Promise<PhotoTempRecoveryStats>;
  /** Optional for older APKs. Read-only full enumeration under photos/ of the selected dataset. */
  listPhotoFiles?(datasetRoot: string): Promise<string[]>;
  debugTerminateInWindow?(window: PhotoTempDebugWindow): Promise<boolean>;
};

// Expo Go / 旧 APK 中没有这个原生模块时返回 null，原型页只展示不可用状态。
export const photoTempModule = requireOptionalNativeModule<PhotoTempNativeModule>('ExpoPhotoTemp');
