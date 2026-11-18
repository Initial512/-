/** Compile-time opt-in AND development runtime. Release builds always stay closed. */
export function accountGate(dev: boolean, flag: unknown) { return dev && flag === 'true'; }
export function isAccountDevelopmentEnabled() { return accountGate(typeof __DEV__ !== 'undefined' && __DEV__, process.env.EXPO_PUBLIC_ACCOUNT_DEV); }
export function accountApiUrl() { return process.env.EXPO_PUBLIC_ACCOUNT_API_URL ?? ''; }
export const GATEWAY_TEST_APPLICATION_ID = 'com.aihealth.mvp.gatewaytest';
export function isGatewayTestBuild(applicationId: string | null) {
  return applicationId === GATEWAY_TEST_APPLICATION_ID && process.env.EXPO_PUBLIC_GATEWAY_TEST === 'true';
}
