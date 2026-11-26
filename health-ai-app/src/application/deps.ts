import type { FetchLike } from '../infrastructure/deepseek/client.ts';
import type { SqlDatabase } from '../infrastructure/persistence/sqlDatabase.ts';
import type { FileOps } from '../infrastructure/photos/photoStore.ts';
import type { ApiKeyStore } from '../infrastructure/secrets/apiKeyStore.ts';
import type { PollingActivity } from './gatewayPolling.ts';
import type { VisionGateway } from './accounts/visionGateway.ts';
import type { MealPhotoCloud } from './mealPhotoCloud.ts';
import type { CloudSyncController } from './cloudSync.ts';
import type { RemoteRecipeCatalog } from '../infrastructure/recipes/remoteCatalog.ts';
/** 界面层只经应用层取用远程食谱库的类型，不直接依赖 infrastructure。 */
export type { CatalogResult, CatalogRow, RemoteRecipeCatalog } from '../infrastructure/recipes/remoteCatalog.ts';

export interface PreparedImageLike {
  base64: string;
  sha256: string;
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
  sync?: CloudSyncController;
  photoCloud?: MealPhotoCloud;
  pollingActivity?: PollingActivity;
  recipeCatalog?: RemoteRecipeCatalog;
  newId: () => string;
  now: () => number;
  tzOffsetMin: () => number;
  isOnline: () => Promise<boolean>;
  prepareImage: (fileUri: string) => Promise<PreparedImageLike>;
  fetchImpl?: FetchLike;
}
