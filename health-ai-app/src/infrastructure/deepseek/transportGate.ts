import type { FetchLike } from './client.ts';
export const NATIVE_TEST_APPLICATION_ID = 'com.aihealth.mvp.nativeconfigtest';
/** Identity is supplied by Android packageName, never an EXPO_PUBLIC flag. No payload is retained. */
export function createTransportGate(applicationId: string | null) {
  let count = 0;
  return {
    kind: applicationId === NATIVE_TEST_APPLICATION_ID ? 'mock' : applicationId === 'com.aihealth.mvp' ? 'real' : 'blocked',
    count: () => count,
    mock: (async () => {
      count++;
      return { status: 200, text: async () => JSON.stringify({ model: 'native-test-mock', choices: [{
        finish_reason: 'stop', message: { content: JSON.stringify({ food_items: [], unreliable_image: true,
          shared_plate_or_portion_ambiguous: false, uncertainty_notes: ['合成任务 Mock，不是食物识别结果'] }) },
      }], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }) };
    }) as FetchLike,
  };
}
let gate = createTransportGate(null);
let configured = false;
export function initializeDeepSeekTransport(applicationId: string | null): void {
  if (configured) return;
  gate = createTransportGate(applicationId); configured = true;
}
export function isNativeTestBuild() { return gate.kind === 'mock'; }
export function mockRequestCount() { return gate.count(); }
export function selectDeepSeekTransport(injected?: FetchLike): FetchLike | null {
  if (gate.kind === 'mock') return gate.mock; // Never accept injected fetch in the isolated APK.
  if (gate.kind === 'real') return injected ?? globalThis.fetch as unknown as FetchLike;
  // Node test fixtures remain injectable. Hermes does not expose Node's process.release.
  if (!configured && typeof process !== 'undefined' && process.release?.name === 'node') return injected ?? null;
  return null;
}
