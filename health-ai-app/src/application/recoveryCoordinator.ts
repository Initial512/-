import type { FontEvidence, NativeConfigurationToken } from '../infrastructure/config/nativeConfig.ts';
import { createDatabaseScope, type SqlDatabaseSource } from '../infrastructure/persistence/sqlDatabase.ts';

export type { FontEvidence } from '../infrastructure/config/nativeConfig.ts';
export interface RecoveryPermit { check(): Promise<boolean> }
const SETTING = 'queue_font_baseline_v1';
/** Only event comparison writes the baseline. A blocked event cannot be cleared by network/timer events. */
export function createRecoveryCoordinator(db: SqlDatabaseSource, read: () => Promise<FontEvidence | null>) {
  const scopedDb = createDatabaseScope(db);
  let chain: Promise<unknown> = Promise.resolve();
  const sample = async () => {
    try { const v = await read(); return v && Number.isFinite(v.scale) && v.scale > 0 ? v : null; }
    catch { return null; }
  };
  return {
    permit(trigger: string): Promise<RecoveryPermit | null> {
      const work = chain.then(async () => {
        const manual = trigger === 'manual' || trigger === 'submitted';
        const current = await sample();
        // Explicit per-photo consent is still checked by the queue. No configuration guess grants consent.
        if (manual) return { check: async () => true };
        if (!current?.trusted) return null;
        let allowed = false;
        await scopedDb.transaction(async (tx) => {
          const row = await tx.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', [SETTING]);
          let prior: { scale?: number; blocked?: boolean; native?: NativeConfigurationToken; blockedResume?: number } | null = null;
          try { prior = row ? JSON.parse(row.value) : null; } catch { /* unknown baseline */ }
          const same = prior?.scale === current.scale && (!current.native || (!!prior?.native &&
            prior.native.processId === current.native.processId && prior.native.configurationSequence === current.native.configurationSequence));
          const normalRecovery = trigger === 'app_resume' && (!current.native || (!!prior?.native &&
            prior.native.processId === current.native.processId && current.native.resumeSequence > (prior.blockedResume ?? prior.native.resumeSequence)));
          allowed = same && (!prior?.blocked || normalRecovery);
          // 内容不变时不写：每轮队列都会走到这里，无条件 UPSERT 会产生无意义的写事务。
          await tx.runAsync('INSERT INTO app_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value IS NOT excluded.value',
            [SETTING, JSON.stringify({ scale: current.scale, blocked: !allowed, native: current.native, blockedResume: allowed ? undefined : (!same ? current.native?.resumeSequence : prior?.blockedResume ?? prior?.native?.resumeSequence) })]);
        });
        if (!allowed) return null;
        return { check: async () => { const next = await sample(); return next?.trusted === true && next.scale === current.scale && (!current.native || JSON.stringify(next.native) === JSON.stringify(current.native)); } };
      }).catch(() => null);
      chain = work.then(() => undefined);
      return work;
    },
  };
}
