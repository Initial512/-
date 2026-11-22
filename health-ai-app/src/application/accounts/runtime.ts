/** Account UI entry point. Infrastructure stays behind the application boundary. */
export { accountSession, initializeAccountRegistry, closeAccountDataset, activateAccountDataset } from '../../infrastructure/accounts/nativeRuntime.ts';
export { withMaintenance } from '../../infrastructure/maintenanceLock.ts';
