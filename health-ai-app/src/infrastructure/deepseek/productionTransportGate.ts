import type { FetchLike } from './client.ts';
/** Production accepts only the identity obtained from Android's native packageName. */
let allowed = false;
let configured = false;
export function isAllowedDeepSeekApplicationId(applicationId: string | null): boolean {
  return applicationId === 'com.aihealth.mvp' || applicationId === 'com.aihealth.mvp.dev';
}
export function initializeDeepSeekTransport(applicationId: string | null): void {
  if (configured) return;
  allowed = isAllowedDeepSeekApplicationId(applicationId);
  configured = true;
}
export function isNativeTestBuild(): boolean { return false; }
export function selectDeepSeekTransport(injected?: FetchLike): FetchLike | null {
  return configured && allowed ? injected ?? globalThis.fetch as unknown as FetchLike : null;
}
