import type { FetchLike } from '../infrastructure/deepseek/client.ts';
import type { SqlDatabase } from '../infrastructure/persistence/sqlDatabase.ts';
import type { FileOps } from '../infrastructure/photos/photoStore.ts';
import type { ApiKeyStore } from '../infrastructure/secrets/apiKeyStore.ts';
import type { VisionGateway } from './accounts/visionGateway.ts';

export interface PreparedImageLike {
  base64: string;
  width: number;
  height: number;
}

/** 应用层依赖注入：App 中注入 Expo 实现，单测中注入 Node 实现/替身 */
export interface AppDeps {
  /** Account development: creating a new profile requires a registered local identity. */
  canCreateHealthProfile?: () => boolean;
  recovery?: { permit(trigger: string): Promise<import('./recoveryCoordinator.ts').RecoveryPermit | null> };
  db: SqlDatabase;
  files: FileOps;
  keys: ApiKeyStore;
  visionGateway?: VisionGateway;
  newId: () => string;
  now: () => number;
  tzOffsetMin: () => number;
  isOnline: () => Promise<boolean>;
  prepareImage: (fileUri: string) => Promise<PreparedImageLike>;
  fetchImpl?: FetchLike;
}
