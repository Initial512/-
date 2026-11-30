// Keep the predicate identical in the partial index and its repair queries.
const hexDigit = '[0-9a-f]';
const operationIdPattern = [8, 4, 4, 4, 12].map(size => hexDigit.repeat(size)).join('-');
export const INVALID_OPERATION_ID = `operation_id NOT GLOB '${operationIdPattern}'`;
export const NEW_OPERATION_ID = "lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(2)))||'-'||lower(hex(randomblob(6)))";

// v2 keeps the snapshot in the outbox. SQLite invalidates this witness in the
// same transaction as any change to the pending snapshot.
export const INITIAL_MANIFEST_V2 = '{"version":2}';
export const CHANGED_INITIAL_MANIFEST_V2 = '{"version":2,"changed":true}';
