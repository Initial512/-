import type { FetchLike } from './client.ts';
/** Production accepts only the identity obtained from Android's native packageName. */
let allowed = false;
let configured = false;
export function initializeDeepSeekTransport(applicationId: string | null): void {
  if (configured) return;
  allowed = applicationId === 'com.aihealth.mvp';
  configured = true;
}
export function isNativeTestBuild(): boolean { return false; }
export function selectDeepSeekTransport(injected?: FetchLike): FetchLike | null {
  return configured && allowed ? injected ?? globalThis.fetch as unknown as FetchLike : null;
}
