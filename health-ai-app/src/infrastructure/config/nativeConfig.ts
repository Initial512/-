export interface NativeConfigurationToken {
  processId: string;
  activitySequence: number;
  lifecycleSequence: number;
  resumeSequence: number;
  configurationSequence: number;
}
export interface FontEvidence { scale: number; trusted: boolean; native?: NativeConfigurationToken }
/** Each read crosses the bridge and actively samples Resources on the Android main thread. */
export function createNativeConfigReader(module: { getSnapshot(requestId: string): Promise<unknown> } | null) {
  let request = 0;
  let process: string | null = null;
  let last: (NativeConfigurationToken & { capturedAtElapsedMs: number }) | null = null;
  return async (): Promise<FontEvidence | null> => {
    try {
      const requestId = String(++request);
      const raw = await module?.getSnapshot(requestId);
      if (!raw || typeof raw !== 'object') return null;
      const v = raw as Record<string, unknown>;
      const fields = ['activitySequence', 'lifecycleSequence', 'resumeSequence', 'configurationSequence'] as const;
      if (v.requestId !== requestId || v.version !== 1 || v.valid !== true || v.state !== 'resumed' || typeof v.processId !== 'string' || !v.processId ||
          typeof v.fontScale !== 'number' || !Number.isFinite(v.fontScale) || v.fontScale <= 0 ||
          typeof v.capturedAtElapsedMs !== 'number' || !Number.isFinite(v.capturedAtElapsedMs) || v.capturedAtElapsedMs < 0 ||
          fields.some((f) => !Number.isSafeInteger(v[f]) || (v[f] as number) < 1)) return null;
      if (process && process !== v.processId) return null;
      const token = v as unknown as NativeConfigurationToken & { capturedAtElapsedMs: number };
      if (last && (token.capturedAtElapsedMs < last.capturedAtElapsedMs || fields.some((f) => token[f] < last![f]))) return null;
      process = token.processId;
      last = { ...token };
      return { scale: v.fontScale, trusted: true, native: { processId: token.processId,
        activitySequence: token.activitySequence, lifecycleSequence: token.lifecycleSequence,
        resumeSequence: token.resumeSequence, configurationSequence: token.configurationSequence } };
    } catch { return null; }
  };
}
