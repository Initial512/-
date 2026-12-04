// Keep the predicate identical in the partial index and its repair queries.
const hexDigit = '[0-9a-f]';
const operationIdPattern = [8, 4, 4, 4, 12].map(size => hexDigit.repeat(size)).join('-');
export const INVALID_OPERATION_ID = `operation_id NOT GLOB '${operationIdPattern}'`;
export const NEW_OPERATION_ID = "lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6)))";

// v2 keeps the snapshot in the outbox. SQLite invalidates this witness in the
// same transaction as any change to the pending snapshot.
export const INITIAL_MANIFEST_V2 = '{"version":2}';
export const CHANGED_INITIAL_MANIFEST_V2 = '{"version":2,"changed":true}';

/** A purely local pending row cannot receive a rejection; known or attempted server sync still needs protection. */
export function mealPhotoDeletionNeedsServerResult(mealId: string): string {
  return `(EXISTS (SELECT 1 FROM sync_entity_versions v
      WHERE v.entity_type='meal' AND v.entity_id=${mealId} AND v.revision>0)
    OR EXISTS (SELECT 1 FROM sync_outbox o
      WHERE o.entity_type='meal' AND o.entity_id=${mealId} AND o.attempts>0)
    OR EXISTS (SELECT 1 FROM sync_state s
      WHERE s.id=1 AND (
        s.privacy_version IS NOT NULL OR s.consented_at IS NOT NULL
        OR s.generation>0 OR s.cursor>0 OR s.bootstrap_complete!=0 OR s.bootstrap_snapshot_id IS NOT NULL
      )))`;
}
