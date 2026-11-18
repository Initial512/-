/** Account UI entry point. Infrastructure stays behind the application boundary. */
export { accountSession, syntheticAccounts, initializeAccountRegistry, closeAccountDataset, activateAccountDataset, backupLegacyDataset } from '../../infrastructure/accounts/nativeRuntime.ts';
export { withMaintenance } from '../../infrastructure/maintenanceLock.ts';
export { hashBackupFile, restoreLegacyBackup } from '../../infrastructure/accounts/nativeRuntime.ts';
