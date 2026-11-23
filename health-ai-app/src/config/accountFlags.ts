/** Compile-time opt-in AND development runtime. Release builds always stay closed. */
export function accountGate(dev: boolean, flag: unknown) { return dev && flag === 'true'; }
export function isAccountDevelopmentEnabled() { return accountGate(typeof __DEV__ !== 'undefined' && __DEV__, process.env.EXPO_PUBLIC_ACCOUNT_DEV); }
export function isWebAccountPreview() {
  return typeof __DEV__ !== 'undefined' && __DEV__ && process.env.EXPO_OS === 'web';
}
export function accountApiUrl() { return isWebAccountPreview() ? '' : process.env.EXPO_PUBLIC_ACCOUNT_API_URL ?? ''; }
export const GATEWAY_TEST_APPLICATION_ID = 'com.aihealth.mvp.gatewaytest';
const RELEASE_APPLICATION_ID = 'com.aihealth.mvp';
export function isManagedGatewayEnabled() {
  return process.env.EXPO_PUBLIC_GATEWAY_TEST === 'true' || process.env.EXPO_PUBLIC_HOSTED_INTERNAL === 'true';
}
export function isManagedGatewayBuild(applicationId: string | null) {
  return (applicationId === GATEWAY_TEST_APPLICATION_ID && process.env.EXPO_PUBLIC_GATEWAY_TEST === 'true')
    || (applicationId === RELEASE_APPLICATION_ID && process.env.EXPO_PUBLIC_HOSTED_INTERNAL === 'true');
}
