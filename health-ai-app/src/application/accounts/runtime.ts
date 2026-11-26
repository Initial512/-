/** Account UI entry point. Infrastructure stays behind the application boundary. */
export { accountSession, initializeAccountRegistry, closeAccountDataset, activateAccountDataset, purgeDeletedAccountDatasets } from '../../infrastructure/accounts/nativeRuntime.ts';
export { withMaintenance } from '../../infrastructure/maintenanceLock.ts';
