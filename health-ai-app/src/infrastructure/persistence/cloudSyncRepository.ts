import { normalizeNutritionTarget } from '../../domain/dashboard/dashboard.ts';
import { needsNutritionPlanConfirmation } from '../../domain/health/nutritionPlan.ts';
import { pickProfileDetails, validateProfileDetails } from '../../domain/health/profileDetails.ts';
import { CENTRAL_MEAL_V1_FORMAT, CENTRAL_MEAL_V2_FORMAT, centralMealDetails, restoreCentralMealRecognition } from '../../domain/recognition/foodRecognition.ts';
import { CHANGED_INITIAL_MANIFEST_V2, INITIAL_MANIFEST_V2, INVALID_OPERATION_ID, NEW_OPERATION_ID } from './cloudSyncSql.ts';
import { readDashboardTarget } from './dashboardRepository.ts';
import { PlanningError, readCurrentPlanning } from './healthRepository.ts';
import { officialPhoto } from './jobFilters.ts';
import { clearRemovedPhotoResult, findUnattributedPhotoResults, retirePhotoNutrition } from './mealPhotoRemovalRepository.ts';
import { syncMealStatusFromJobs } from './mealStatusSync.ts';
import { createDatabaseScope, type SqlDatabase, type SqlDatabaseSource, type SqlExecutor, type SqlValue } from './sqlDatabase.ts';
import { snapshotFoodsJson } from './sqlFragments.ts';

export type SyncEntityType = 'meal' | 'profile' | 'nutrition_plan' | 'weight_entry';
export type SyncRecord = {
  entity_type: SyncEntityType;
  entity_id: string;
  revision: number;
  deleted: boolean;
  payload: Record<string, unknown> | null;
};
export type SyncChange = SyncRecord & { cursor: number };
export type PhotoFileMatches = (path: string, sha256: string, byteSize: number) => Promise<boolean>;
export type SyncState = {
  owner_user_id: string; dataset_id: string; device_id: string; cursor: number; generation: number;
  privacy_version: string | null; consented_at: number | null; bootstrap_snapshot_id: string | null;
  bootstrap_offset: number; bootstrap_complete: number; has_bootstrap_manifest: number;
  disabled: number; applying_remote: number; reset_operation_id: string | null; reset_pending: number;
  retry_after: number; failures: number; last_status: string; last_error: string | null; updated_at: number;
};
export type OutboxRow = {
  operation_id: string; entity_type: SyncEntityType; entity_id: string; schema_version: number;
  deleted: number; payload_json: string | null; state: 'pending' | 'isolated'; attempts: number;
  last_error: string | null; created_at: number; updated_at: number;
};
type Row = Record<string, SqlValue>;

export async function initializeSyncState(rawDb: SqlDatabaseSource, identity: { ownerUserId: string; datasetId: string; deviceId: string }, now: number): Promise<SyncState> {
  const db = createDatabaseScope(rawDb);
  await db.runAsync(`INSERT INTO sync_state(id,owner_user_id,dataset_id,device_id,updated_at) VALUES(1,?,?,?,?)
    ON CONFLICT(id) DO NOTHING`, [identity.ownerUserId, identity.datasetId, identity.deviceId, now]);
  const state = await getSyncState(db);
  if (!state || state.owner_user_id !== identity.ownerUserId || state.dataset_id !== identity.datasetId) throw new Error('云同步身份与数据集不一致');
  return state;
}

export async function getSyncState(db: Pick<SqlDatabase, 'getFirstAsync'>): Promise<SyncState | null> {
  return db.getFirstAsync<SyncState>(`SELECT owner_user_id,dataset_id,device_id,cursor,generation,privacy_version,consented_at,
    bootstrap_snapshot_id,bootstrap_offset,bootstrap_complete,
    (bootstrap_manifest_json IS NOT NULL AND bootstrap_manifest_json<>'') AS has_bootstrap_manifest,
    disabled,applying_remote,reset_operation_id,reset_pending,retry_after,failures,last_status,last_error,updated_at
    FROM sync_state WHERE id=1`);
}

function object(value: unknown): Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function json(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) => nested === undefined ? null : nested);
}
function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null;
  try { return JSON.parse(value); } catch { return null; }
}
function rows(value: unknown): Row[] { return Array.isArray(value) ? value as Row[] : []; }

const MEAL_SOURCE_COLUMNS = `id,meal_id,photo_id,model,created_at,updated_at,
  CASE WHEN json_valid(result_json) THEN json_extract(result_json,'$.central_meal') END AS central_meal_json,
  CASE WHEN json_valid(result_json) THEN json_extract(result_json,'$.food_items[0].estimated_portion_g') END AS central_meal_grams`;

function centralSourceFood(foods: Row[], source: Row, revision: SqlValue | undefined): Row | undefined {
  const matched = foods.filter(food => food.source_job_id === source.id && food.source_photo_id === source.photo_id
    && food.meal_id === source.meal_id && food.meal_revision === revision && food.status === 'active');
  return matched.length === 1 && matched[0]?.candidate_index === 0 ? matched[0] : undefined;
}

function syncedPhotoDescriptor(photo: Row): Row {
  return (parsed(photo.remote_photo_json) as Row | null) ?? photo;
}

function mealPayload(
  meal: Row | null, photos: Row[], foods: Row[], corrections: Row[], sources: Row[], unattributedResult: boolean,
): Record<string, unknown> {
  if (!meal || meal.deleted_at !== null) return { schema_version: 1 };
  const visiblePhotos = new Map(photos.filter(photo => photo.status !== 'deleted').map(photo => [photo.id, photo]));
  return {
    schema_version: 1,
    ...(unattributedResult || meal.photo_removal_blocked === 1 ? { photo_removal_blocked: true }
      : meal.photo_removal_blocked === 0 ? { photo_removal_blocked: false } : {}),
    meal: {
      id: meal.id, client_op_id: meal.client_op_id, captured_at_utc: meal.captured_at_utc,
      local_tz_offset_min: meal.local_tz_offset_min, statistics_date: meal.statistics_date,
      meal_type: meal.meal_type, status: meal.status, revision: meal.revision,
      created_at: meal.created_at, updated_at: meal.updated_at, deleted_at: meal.deleted_at,
      user_description: meal.user_description,
    },
    photos: photos.map(photo => {
      const descriptor = syncedPhotoDescriptor(photo);
      return {
        id: photo.id, meal_id: photo.meal_id, sha256: descriptor.sha256, byte_size: descriptor.byte_size,
        width: descriptor.width, height: descriptor.height, capture_source: descriptor.capture_source,
        status: photo.status === 'deleted' ? 'deleted' : descriptor.status, created_at: descriptor.created_at,
        ...(photo.official === 0 ? { official: false } : {}),
        ...(photo.nutrition_deleted === 1 ? { nutrition_deleted: true } : {}),
      };
    }),
    foods: foods.map(food => ({
      id: food.id, meal_id: food.meal_id, meal_revision: food.meal_revision, display_name: food.display_name,
      status: food.status, kcal_est: food.kcal_est, kcal_low: food.kcal_low, kcal_high: food.kcal_high,
      protein_g: food.protein_g, fat_g: food.fat_g, carbs_g: food.carbs_g, source_kind: food.source_kind,
      source_ref: food.source_ref, source_version: food.source_version, uncertainty_notes: food.uncertainty_notes,
      updated_at: food.updated_at, source_photo_id: food.source_photo_id, source_job_id: food.source_job_id,
      candidate_index: food.candidate_index, intake_ratio: food.intake_ratio,
    })),
    corrections: corrections.map(correction => ({
      id: correction.id, meal_id: correction.meal_id, food_id: correction.food_id,
      display_name: correction.display_name, portion_note: correction.portion_note, created_at: correction.created_at,
      estimate: parsed(correction.estimate_json), intake_ratio: correction.intake_ratio, linked_revision: correction.linked_revision,
    })),
    sources: sources.map(source => {
      const details = centralMealDetails(parsed(source.central_meal_json));
      const grams = optionalNumber(source.central_meal_grams);
      const photo = visiblePhotos.get(source.photo_id);
      return { id: source.id, meal_id: source.meal_id, photo_id: source.photo_id,
        created_at: source.created_at, updated_at: source.updated_at,
        ...(details && grams !== null && photo && (!photo.remote_photo_json || source.model === 'cloud_sync')
            && centralSourceFood(foods, source, meal.revision)
          ? { central_meal: { ...details, grams } } : {}),
      };
    }),
  };
}

export async function serializeEntity(tx: SqlExecutor, entityType: SyncEntityType, entityId: string): Promise<{ deleted: boolean; payload: Record<string, unknown> }> {
  if (entityType === 'meal') {
    const meal = await tx.getFirstAsync<Row>('SELECT * FROM meals WHERE id=?', [entityId]);
    if (!meal || meal.deleted_at !== null) return { deleted: true, payload: { schema_version: 1 } };
    const [photos, foods, corrections, sources, attributionIssues] = await Promise.all([
      tx.getAllAsync<Row>(`SELECT p.*,CASE WHEN ${officialPhoto('p')} THEN 1 ELSE 0 END AS official
        FROM meal_photos p WHERE meal_id=? ORDER BY created_at,id`, [entityId]),
      tx.getAllAsync<Row>('SELECT * FROM food_items WHERE meal_id=? ORDER BY meal_revision,id', [entityId]),
      tx.getAllAsync<Row>('SELECT * FROM meal_food_corrections WHERE meal_id=? ORDER BY created_at,id', [entityId]),
      tx.getAllAsync<Row>(`SELECT ${MEAL_SOURCE_COLUMNS} FROM ai_jobs
        WHERE meal_id=? AND state='completed' AND result_json IS NOT NULL ORDER BY created_at,id`, [entityId]),
      findUnattributedPhotoResults(tx, [entityId]),
    ]);
    return { deleted: false, payload: mealPayload(meal, photos, foods, corrections, sources, attributionIssues.has(entityId)) };
  }
  if (entityType === 'profile') {
    const profile = await tx.getFirstAsync<Row>('SELECT * FROM health_profiles WHERE id=?', [entityId]);
    if (!profile) return { deleted: true, payload: { schema_version: 1 } };
    const details = await tx.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='health_profile_details_v1'");
    const onboarding = await tx.getFirstAsync<{ value: string }>("SELECT value FROM app_settings WHERE key='health_onboarding_seen'");
    return { deleted: false, payload: { schema_version: 1, profile, details: parsed(details?.value), onboarding_seen: onboarding?.value === '1' } };
  }
  if (entityType === 'nutrition_plan') {
    const plan = await tx.getFirstAsync<Row>('SELECT * FROM nutrition_plans WHERE id=?', [entityId]);
    return plan ? { deleted: false, payload: { schema_version: 1, plan } } : { deleted: true, payload: { schema_version: 1 } };
  }
  const weight = await tx.getFirstAsync<Row>('SELECT * FROM weight_entries WHERE id=?', [entityId]);
  return weight && weight.deleted_at === null
    ? { deleted: false, payload: { schema_version: 1, weight } }
    : { deleted: true, payload: { schema_version: 1 } };
}

/** Compare stored content, since applying a record can preserve local fields or only update bookkeeping. */
export async function readConflictContent(tx: SqlExecutor, { entity_type: type, entity_id: id }: SyncRecord, now: number): Promise<unknown> {
  if (type === 'weight_entry') return tx.getFirstAsync(
    'SELECT measured_at,weight_kg FROM weight_entries WHERE id=? AND deleted_at IS NULL', [id]);
  if (type === 'nutrition_plan') {
    const target = normalizeNutritionTarget(await readDashboardTarget(tx, now));
    const planning = await readCurrentPlanning(tx).catch(error => {
      // Home omits the confirmation notice if the local profile cannot be read.
      if (error instanceof PlanningError && error.code === 'corrupt') return null;
      throw error;
    });
    return { target: target && { kcal: target.kcal, protein: target.protein, fat: target.fat, carbs: target.carbs },
      needsConfirmation: needsNutritionPlanConfirmation(planning?.profile?.revision, planning?.current?.profile_revision) };
  }
  if (type === 'profile') {
    const { deleted, payload } = await serializeEntity(tx, type, id);
    if (deleted) return null;
    const profile = object(payload.profile);
    const details = object(payload.details);
    const picked = details.profileRevision === profile.revision ? pickProfileDetails(details.details) : null;
    return { input: parsed(profile.input_json), eligibility: profile.eligibility_status, onboardingSeen: payload.onboarding_seen,
      exerciseFrequency: picked && validateProfileDetails(picked) ? picked.exerciseFrequency : null };
  }
  const meal = await tx.getFirstAsync<Row & { revision: number }>(`SELECT captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,user_description,revision,
    ${snapshotFoodsJson('m')} AS snapshot_foods FROM meals m WHERE id=? AND deleted_at IS NULL AND status<>'cancelled'`, [id]);
  if (!meal) return null;
  const { revision, snapshot_foods, ...content } = meal;
  const [photos, foods, corrections] = await Promise.all([
    tx.getAllAsync(`SELECT p.id,p.status,p.sha256,p.capture_source FROM meal_photos p
      WHERE p.meal_id=? AND p.status<>'deleted' AND ${officialPhoto('p')} ORDER BY p.created_at,p.id`, [id]),
    tx.getAllAsync<Row>(`SELECT id,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,intake_ratio,source_photo_id,
      (source_kind IN ('database','recipe_template','ai_fallback') AND trim(source_ref)<>'' AND trim(source_version)<>'') AS has_nutrition_source
      FROM food_items WHERE meal_id=? AND meal_revision=? AND status<>'deleted' ORDER BY id`, [id, revision]),
    tx.getAllAsync<Row>(`SELECT c.display_name,c.portion_note,c.estimate_json,c.intake_ratio,f.source_photo_id FROM meal_food_corrections c
      LEFT JOIN food_items f ON f.id=c.food_id AND f.meal_id=c.meal_id
      WHERE c.meal_id=? AND (c.food_id IS NULL OR c.linked_revision=?) ORDER BY c.created_at,c.id`, [id, revision]),
  ]);
  const portions = new Map(rows(parsed(snapshot_foods)).map(({ id, whole_dish, visible_count, estimated_portion_g }) =>
    [id, { whole_dish, visible_count, estimated_portion_g }]));
  return { content, photos, foods: foods.map(({ id, ...food }) => ({ ...food, portion: portions.get(id) })),
    corrections: corrections.map(({ estimate_json, ...correction }) => ({ ...correction, estimate: parsed(estimate_json) })) };
}

async function ensureOperationIds(tx: SqlExecutor, limit?: number): Promise<number> {
  const where = limit === undefined ? INVALID_OPERATION_ID : `operation_id IN (
    SELECT operation_id FROM sync_outbox WHERE ${INVALID_OPERATION_ID} LIMIT ?
  )`;
  const result = await tx.runAsync(`UPDATE sync_outbox SET operation_id=${NEW_OPERATION_ID} WHERE ${where}`,
    limit === undefined ? [] : [limit]);
  return result.changes;
}

type DirtyOutboxRow = Pick<OutboxRow, 'operation_id' | 'entity_type' | 'entity_id' | 'created_at'>;
type SerializedEntity = { deleted: boolean; payload: Record<string, unknown> };
const SERIALIZE_CHUNK_SIZE = 100;

function groupByMeal(rows: Row[]): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const id = String(row.meal_id);
    const bucket = grouped.get(id);
    if (bucket) bucket.push(row);
    else grouped.set(id, [row]);
  }
  return grouped;
}

async function serializeMealChunk(tx: SqlExecutor, chunk: DirtyOutboxRow[]): Promise<SerializedEntity[]> {
  const ids = chunk.map(row => row.entity_id);
  const marks = ids.map(() => '?').join(',');
  const [meals, photoRows, foodRows, correctionRows, sourceRows, attributionIssues] = await Promise.all([
    tx.getAllAsync<Row>(`SELECT * FROM meals WHERE id IN (${marks})`, ids),
    tx.getAllAsync<Row>(`SELECT p.*,CASE WHEN ${officialPhoto('p')} THEN 1 ELSE 0 END AS official
      FROM meal_photos p WHERE meal_id IN (${marks}) ORDER BY meal_id,created_at,id`, ids),
    tx.getAllAsync<Row>(`SELECT * FROM food_items WHERE meal_id IN (${marks}) ORDER BY meal_id,meal_revision,id`, ids),
    tx.getAllAsync<Row>(`SELECT * FROM meal_food_corrections WHERE meal_id IN (${marks}) ORDER BY meal_id,created_at,id`, ids),
    tx.getAllAsync<Row>(`SELECT ${MEAL_SOURCE_COLUMNS} FROM ai_jobs
      WHERE meal_id IN (${marks}) AND state='completed' AND result_json IS NOT NULL ORDER BY meal_id,created_at,id`, ids),
    findUnattributedPhotoResults(tx, ids),
  ]);
  const mealById = new Map(meals.map(meal => [String(meal.id), meal]));
  const photos = groupByMeal(photoRows);
  const foods = groupByMeal(foodRows);
  const corrections = groupByMeal(correctionRows);
  const sources = groupByMeal(sourceRows);
  return chunk.map(row => {
    const meal = mealById.get(row.entity_id) ?? null;
    if (!meal || meal.deleted_at !== null) return { deleted: true, payload: { schema_version: 1 } };
    return { deleted: false, payload: mealPayload(meal, photos.get(row.entity_id) ?? [], foods.get(row.entity_id) ?? [],
      corrections.get(row.entity_id) ?? [], sources.get(row.entity_id) ?? [], attributionIssues.has(row.entity_id)) };
  });
}

async function serializeProfileChunk(tx: SqlExecutor, chunk: DirtyOutboxRow[]): Promise<SerializedEntity[]> {
  const ids = chunk.map(row => row.entity_id);
  const marks = ids.map(() => '?').join(',');
  const [profiles, settings] = await Promise.all([
    tx.getAllAsync<Row>(`SELECT * FROM health_profiles WHERE id IN (${marks})`, ids),
    tx.getAllAsync<{ key: string; value: string }>(`SELECT key,value FROM app_settings
      WHERE key IN ('health_profile_details_v1','health_onboarding_seen')`),
  ]);
  const profileById = new Map(profiles.map(profile => [String(profile.id), profile]));
  const settingByKey = new Map(settings.map(setting => [setting.key, setting.value]));
  return chunk.map(row => {
    const profile = profileById.get(row.entity_id);
    if (!profile) return { deleted: true, payload: { schema_version: 1 } };
    return { deleted: false, payload: { schema_version: 1, profile,
      details: parsed(settingByKey.get('health_profile_details_v1')),
      onboarding_seen: settingByKey.get('health_onboarding_seen') === '1' } };
  });
}

async function writeSerializedRows(tx: SqlExecutor, chunk: DirtyOutboxRow[], serialized: SerializedEntity[], now: number): Promise<void> {
  const params: SqlValue[] = [];
  for (let index = 0; index < chunk.length; index++) {
    const row = chunk[index]!;
    const value = serialized[index]!;
    params.push(row.operation_id, row.entity_type, row.entity_id, value.deleted ? 1 : 0, json(value.payload), row.created_at, now);
  }
  await tx.runAsync(`INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,payload_json,created_at,updated_at)
    VALUES ${chunk.map(() => '(?,?,?,?,?,?,?)').join(',')}
    ON CONFLICT(entity_type,entity_id) DO UPDATE SET deleted=excluded.deleted,payload_json=excluded.payload_json,updated_at=excluded.updated_at
    WHERE sync_outbox.payload_json IS NULL AND sync_outbox.state='pending'`, params);
}

async function serializeDirtyRows(tx: SqlExecutor, dirty: DirtyOutboxRow[], now: number): Promise<void> {
  for (const entityType of ['meal', 'profile', 'nutrition_plan', 'weight_entry'] as const) {
    const typed = dirty.filter(row => row.entity_type === entityType);
    for (let start = 0; start < typed.length; start += SERIALIZE_CHUNK_SIZE) {
      const chunk = typed.slice(start, start + SERIALIZE_CHUNK_SIZE);
      let serialized: SerializedEntity[];
      if (entityType === 'meal') serialized = await serializeMealChunk(tx, chunk);
      else if (entityType === 'profile') serialized = await serializeProfileChunk(tx, chunk);
      else {
        const ids = chunk.map(row => row.entity_id);
        const marks = ids.map(() => '?').join(',');
        if (entityType === 'nutrition_plan') {
          const plans = await tx.getAllAsync<Row>(`SELECT * FROM nutrition_plans WHERE id IN (${marks})`, ids);
          const byId = new Map(plans.map(plan => [String(plan.id), plan]));
          serialized = chunk.map(row => {
            const plan = byId.get(row.entity_id);
            return plan ? { deleted: false, payload: { schema_version: 1, plan } } : { deleted: true, payload: { schema_version: 1 } };
          });
        } else {
          const weights = await tx.getAllAsync<Row>(`SELECT * FROM weight_entries WHERE id IN (${marks})`, ids);
          const byId = new Map(weights.map(weight => [String(weight.id), weight]));
          serialized = chunk.map(row => {
            const weight = byId.get(row.entity_id);
            return weight && weight.deleted_at === null
              ? { deleted: false, payload: { schema_version: 1, weight } }
              : { deleted: true, payload: { schema_version: 1 } };
          });
        }
      }
      await writeSerializedRows(tx, chunk, serialized, now);
    }
  }
}

/** Serializes inside the caller's write transaction, so retention can never erase an unserialized child. */
export async function serializeDirtyOutbox(rawDb: SqlDatabaseSource, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  await db.transaction(async tx => {
    await ensureOperationIds(tx);
    const dirty = await tx.getAllAsync<DirtyOutboxRow>(`SELECT operation_id,entity_type,entity_id,created_at FROM sync_outbox
      WHERE payload_json IS NULL AND state='pending' ORDER BY updated_at`);
    await serializeDirtyRows(tx, dirty, now);
  });
}

const INITIAL_MANIFEST_SOURCES = [
  ['meal', 'meals'], ['profile', 'health_profiles'], ['nutrition_plan', 'nutrition_plans'], ['weight_entry', 'weight_entries'],
] as const;
type SeedCheckpoint = { bootstrap_seed_table: number; bootstrap_seed_after: string | null };

async function seedInitialChunk(tx: SqlExecutor, checkpoint: SeedCheckpoint,
  [entityType, table]: typeof INITIAL_MANIFEST_SOURCES[number], now: number): Promise<void> {
  const after = checkpoint.bootstrap_seed_after;
  const lowerBound = after === null ? [] : [after];
  const lowerPredicate = after === null ? '' : 'id>? AND ';
  const rows = await tx.getAllAsync<{ id: string }>(`SELECT id FROM ${table}
    ${after === null ? '' : 'WHERE id>?'} ORDER BY id LIMIT ?`, [...lowerBound, SERIALIZE_CHUNK_SIZE]);
  const lastId = rows.at(-1)?.id;
  if (lastId !== undefined) {
    await tx.runAsync(`INSERT INTO sync_outbox(operation_id,entity_type,entity_id,deleted,created_at,updated_at)
      SELECT ${NEW_OPERATION_ID},'${entityType}',id,0,?,? FROM ${table} source
      WHERE ${lowerPredicate}id<=? AND NOT EXISTS (
        SELECT 1 FROM sync_outbox WHERE entity_type='${entityType}' AND entity_id=source.id
      )`, [now, now, ...lowerBound, lastId]);
  }
  const more = rows.length === SERIALIZE_CHUNK_SIZE;
  await tx.runAsync('UPDATE sync_state SET bootstrap_seed_table=?,bootstrap_seed_after=? WHERE id=1',
    [more ? checkpoint.bootstrap_seed_table : checkpoint.bootstrap_seed_table + 1, more ? lastId ?? null : null]);
}

/** Freeze at the final commit, after all seed ranges and all current dirty operations are complete. */
export async function prepareInitialManifest(rawDb: SqlDatabaseSource, now: number): Promise<void> {
  const db = createDatabaseScope(rawDb);
  let finished = false;
  while (!finished) {
    await db.transaction(async tx => {
      const checkpoint = await tx.getFirstAsync<SeedCheckpoint>(`SELECT bootstrap_seed_table,bootstrap_seed_after FROM sync_state
        WHERE id=1 AND bootstrap_complete=0 AND bootstrap_snapshot_id IS NULL AND disabled=0 AND reset_pending=0
          AND (bootstrap_manifest_json IS NULL OR bootstrap_manifest_json='')`);
      if (!checkpoint) { finished = true; return; }

      // Pre-sync records need seeding. Once sync_state exists, triggers cover
      // edits, inserts behind the seed cursor, and deletes in any range.
      const source = INITIAL_MANIFEST_SOURCES[checkpoint.bootstrap_seed_table];
      if (source) {
        await seedInitialChunk(tx, checkpoint, source, now);
        return;
      }

      // Give ID repair and serialization separate transactions to keep the entity limit.
      if (await ensureOperationIds(tx, SERIALIZE_CHUNK_SIZE) > 0) return;
      const dirty = await tx.getAllAsync<DirtyOutboxRow>(`SELECT operation_id,entity_type,entity_id,created_at FROM sync_outbox
        WHERE payload_json IS NULL AND state='pending' ORDER BY updated_at,entity_type,entity_id LIMIT ?`, [SERIALIZE_CHUNK_SIZE]);
      if (dirty.length) {
        await serializeDirtyRows(tx, dirty, now);
        return;
      }

      await tx.runAsync(`UPDATE sync_state SET bootstrap_manifest_json=?,updated_at=?,
        bootstrap_seed_table=0,bootstrap_seed_after=NULL WHERE id=1`, [INITIAL_MANIFEST_V2, now]);
      finished = true;
    });
  }
}

export async function verifyInitialManifest(rawDb: SqlDatabaseSource): Promise<boolean> {
  const db = createDatabaseScope(rawDb);
  let valid = true;
  await db.readTransaction(async tx => {
    const state = await tx.getFirstAsync<SeedCheckpoint & { bootstrap_manifest_json: string | null }>(
      'SELECT bootstrap_manifest_json,bootstrap_seed_table,bootstrap_seed_after FROM sync_state WHERE id=1');
    if (state && (state.bootstrap_seed_table !== 0 || state.bootstrap_seed_after !== null)) { valid = false; return; }
    const manifest = state?.bootstrap_manifest_json;
    if (!manifest || manifest === INITIAL_MANIFEST_V2) return;
    if (manifest === CHANGED_INITIAL_MANIFEST_V2) { valid = false; return; }
    // Installed v14–v19 databases may still have the full pending snapshot.
    const pending = await tx.getAllAsync<Pick<OutboxRow, 'operation_id' | 'entity_type' | 'entity_id' | 'deleted' | 'payload_json'>>(
      "SELECT operation_id,entity_type,entity_id,deleted,payload_json FROM sync_outbox WHERE state='pending' ORDER BY entity_type,entity_id");
    const actual = pending.map(row => ({ operation_id: row.operation_id, entity_type: row.entity_type, entity_id: row.entity_id,
      deleted: row.deleted, payload_json: row.payload_json }));
    valid = JSON.stringify(actual) === JSON.stringify(parsed(manifest));
  });
  return valid;
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value) throw new Error(`远端记录缺少 ${name}`);
  return value;
}
function requiredNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`远端记录缺少 ${name}`);
  return value;
}
function optionalNumber(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) ? value : null; }
function optionalString(value: unknown): string | null { return typeof value === 'string' ? value : null; }
function intBoolean(value: unknown): number { return value === true || value === 1 ? 1 : 0; }

/** Rebuild the old-reader snapshot from the linked food row and the synchronized labels. */
function restoreCentralMealSource(source: Row, foods: Row[], revision: number): string | null {
  if (source.central_meal == null) return null;
  const metadata = object(source.central_meal);
  const details = centralMealDetails(metadata);
  if (!details) throw new Error('远端中央主餐的菜品或食材名称列表无效');
  const food = centralSourceFood(foods, source, revision);
  if (!food) throw new Error('远端中央主餐与有效食物的任务或照片来源不一致');
  const result = restoreCentralMealRecognition({
    format: details.ingredients === undefined ? CENTRAL_MEAL_V2_FORMAT : CENTRAL_MEAL_V1_FORMAT,
    meal_name: food.display_name, ...details, grams: metadata.grams,
    kcal: food.kcal_est, protein_g: food.protein_g, fat_g: food.fat_g, carbs_g: food.carbs_g,
  });
  if (!result.ok) throw new Error(`远端中央主餐无效: ${result.reason}`);
  return json(result.value);
}

async function applyMeal(tx: SqlExecutor, id: string, payload: Record<string, unknown>, now: number,
  rejectedPhotoIds: ReadonlySet<string>, photoFileMatches?: PhotoFileMatches): Promise<void> {
  const meal = object(payload.meal);
  if (requiredString(meal.id, 'meal.id') !== id) throw new Error('远端餐食标识不一致');
  const status = requiredString(meal.status, 'meal.status');
  const revision = requiredNumber(meal.revision, 'meal.revision');
  const safeStatus = ['queued', 'processing', 'retry_wait'].includes(status) ? 'local_saved' : status;
  const restoring = !!await tx.getFirstAsync('SELECT 1 FROM meals WHERE id=? AND deleted_at IS NOT NULL', [id]);
  const attributionBlock = typeof payload.photo_removal_blocked === 'boolean' ? Number(payload.photo_removal_blocked) : null;
  await tx.runAsync(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at,deleted_at,user_description,photo_removal_blocked)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET client_op_id=excluded.client_op_id,captured_at_utc=excluded.captured_at_utc,
    local_tz_offset_min=excluded.local_tz_offset_min,statistics_date=excluded.statistics_date,meal_type=excluded.meal_type,
    status=CASE WHEN excluded.status='local_saved' AND meals.status IN ('queued','processing','retry_wait')
      THEN meals.status ELSE excluded.status END,
    revision=excluded.revision,created_at=excluded.created_at,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at,user_description=excluded.user_description,
    photo_removal_blocked=CASE WHEN meals.photo_removal_blocked=1 THEN 1 ELSE excluded.photo_removal_blocked END`,
  [id, requiredString(meal.client_op_id, 'client_op_id'), requiredNumber(meal.captured_at_utc, 'captured_at_utc'),
    requiredNumber(meal.local_tz_offset_min, 'local_tz_offset_min'), requiredString(meal.statistics_date, 'statistics_date'),
    optionalString(meal.meal_type), safeStatus, revision, requiredNumber(meal.created_at, 'created_at'),
    requiredNumber(meal.updated_at, 'updated_at'), optionalNumber(meal.deleted_at), optionalString(meal.user_description), attributionBlock]);

  await tx.runAsync('DELETE FROM meal_food_corrections WHERE meal_id=?', [id]);
  await tx.runAsync('DELETE FROM food_items WHERE meal_id=?', [id]);
  const localPhotos = await tx.getAllAsync<Row>(
    `SELECT p.*, CASE WHEN ${officialPhoto('p')} THEN 1 ELSE 0 END AS effective_official FROM meal_photos p WHERE meal_id=?`,
    [id],
  );
  const localById = new Map(localPhotos.map(photo => [String(photo.id), photo]));
  const removedNutrition = new Set(localPhotos.filter(photo => photo.nutrition_deleted === 1).map(photo => String(photo.id)));
  const photos: Record<string, unknown>[] = rows(payload.photos);
  const replacedPhotoJobs = new Set<string>();
  for (const value of photos) {
    const photoId = requiredString(value.id, 'photo.id');
    if (requiredString(value.meal_id, 'photo.meal_id') !== id) throw new Error('远端照片来源不一致');
    const local = localById.get(photoId);
    const remoteStatus = requiredString(value.status, 'photo.status');
    const sha = requiredString(value.sha256, 'photo.sha256');
    const official = value.official === false || local?.effective_official === 0 ? 0
      : local ? (local.official as number | null) : 1;
    const deleteNutrition = remoteStatus === 'deleted' && value.nutrition_deleted === true;
    if (deleteNutrition) removedNutrition.add(photoId);
    const restoreRejectedPhoto = local?.nutrition_deleted === 1 && rejectedPhotoIds.has(photoId);
    if (restoreRejectedPhoto) removedNutrition.delete(photoId);
    if (local && local.official !== official) {
      await tx.runAsync('UPDATE meal_photos SET official=? WHERE id=? AND meal_id=?', [official, photoId, id]);
    }
    if (local?.status === 'deleted' && !restoreRejectedPhoto && (!restoring || local.nutrition_deleted === 1)) {
      if (deleteNutrition && local.nutrition_deleted !== 1) {
        await tx.runAsync('UPDATE meal_photos SET nutrition_deleted=1 WHERE id=? AND meal_id=?', [photoId, id]);
      }
      continue;
    }
    if (local && syncedPhotoDescriptor(local).sha256 !== sha) {
      // A photo ID can survive a JPEG change. Existing tasks still describe the old bytes.
      const jobs = await tx.getAllAsync<{ id: string }>('SELECT id FROM ai_jobs WHERE meal_id=? AND photo_id=?', [id, photoId]);
      for (const job of jobs) replacedPhotoJobs.add(job.id);
      await tx.runAsync(`UPDATE ai_jobs SET result_json=json_remove(result_json,'$.central_meal')
        WHERE meal_id=? AND photo_id=?
          AND json_type(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.central_meal')='object'`,
      [id, photoId]);
    }
    const keepLocal = local?.status === 'local_saved' && remoteStatus !== 'deleted';
    if (keepLocal && local.sha256 === sha) {
      if (local.remote_photo_json !== null) {
        await tx.runAsync('UPDATE meal_photos SET remote_photo_json=NULL WHERE id=?', [photoId]);
      }
      continue;
    }
    const descriptor = {
      sha256: sha, byte_size: requiredNumber(value.byte_size, 'photo.byte_size'),
      width: optionalNumber(value.width), height: optionalNumber(value.height),
      capture_source: requiredString(value.capture_source, 'photo.capture_source'),
      status: remoteStatus, created_at: requiredNumber(value.created_at, 'photo.created_at'),
    };
    if (keepLocal) {
      const snapshot = json(descriptor);
      if (local.remote_photo_json !== snapshot) {
        await tx.runAsync('UPDATE meal_photos SET remote_photo_json=? WHERE id=?', [snapshot, photoId]);
      }
      continue;
    }
    const changedRejectedBytes = !!(restoreRejectedPhoto && local && local.sha256 !== sha);
    const path = typeof local?.relative_path === 'string' ? local.relative_path : `photos/cloud-sync/${photoId}.jpg`;
    const retainedFiles = !!(restoreRejectedPhoto && !changedRejectedBytes && photoFileMatches
      && await photoFileMatches(path, descriptor.sha256, descriptor.byte_size).catch(() => false));
    const nextStatus = remoteStatus === 'deleted' ? 'deleted' : retainedFiles ? 'local_saved' : 'missing';
    await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at,nutrition_deleted,official)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET relative_path=excluded.relative_path,sha256=excluded.sha256,byte_size=excluded.byte_size,width=excluded.width,
      height=excluded.height,capture_source=excluded.capture_source,status=excluded.status,created_at=excluded.created_at,
      remote_photo_json=NULL,nutrition_deleted=excluded.nutrition_deleted,official=excluded.official`,
    [photoId, id, path, descriptor.sha256, descriptor.byte_size, descriptor.width, descriptor.height,
      descriptor.capture_source, nextStatus, descriptor.created_at, deleteNutrition ? 1 : 0, official]);
    if ((restoring || restoreRejectedPhoto) && nextStatus !== 'deleted') {
      await tx.runAsync('DELETE FROM meal_photo_file_deletions WHERE relative_path=?', [path]);
    }
  }

  const foods = rows(payload.foods);
  const sourceValues = rows(payload.sources);
  const sourceIds = new Set(sourceValues.map(source => requiredString(source.id, 'source.id')));
  for (const food of foods) {
    const sourceJob = optionalString(food.source_job_id);
    const sourcePhoto = optionalString(food.source_photo_id);
    if (sourceJob && !sourceIds.has(sourceJob) && !sourceValues.some(source => source.id === sourceJob)) {
      if (!sourcePhoto) throw new Error('远端任务缺少照片来源');
      sourceValues.push({ id: sourceJob, meal_id: id, photo_id: sourcePhoto,
        created_at: now, updated_at: now });
    }
    if (sourcePhoto && !photos.some(photo => photo.id === sourcePhoto) && !localById.has(sourcePhoto)) {
      await tx.runAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,width,height,capture_source,status,created_at)
        VALUES(?,?,?, ?,1,NULL,NULL,'library','missing',?) ON CONFLICT(id) DO NOTHING`,
      [sourcePhoto, id, `photos/cloud-sync/${sourcePhoto}.jpg`, '0'.repeat(64), now]);
    }
  }
  if (sourceValues.length) {
    await tx.runAsync("DELETE FROM ai_jobs WHERE id=? AND model='cloud_sync'", [`cloud-sync-${id}`]);
  } else if (photos.length && !await tx.getFirstAsync(
    "SELECT 1 FROM ai_jobs WHERE meal_id=? AND state!='cancelled' AND model IS NOT 'cloud_sync' LIMIT 1", [id])) {
    const first = photos[0]!;
    sourceValues.push({ id: `cloud-sync-${id}`, meal_id: id, photo_id: requiredString(first.id, 'photo.id'), result: null,
      created_at: requiredNumber(meal.updated_at, 'updated_at'), updated_at: requiredNumber(meal.updated_at, 'updated_at') });
  }
  for (const source of sourceValues) {
    const jobId = requiredString(source.id, 'source.id');
    const photoId = requiredString(source.photo_id, 'source.photo_id');
    if (requiredString(source.meal_id, 'source.meal_id') !== id) throw new Error('远端任务来源不一致');
    const state = sourceIds.has(jobId) || (foods.length > 0 && safeStatus === 'completed') ? 'completed'
      : safeStatus === 'failed_final' ? 'failed_final' : 'cancelled';
    const result = replacedPhotoJobs.has(jobId) ? null : restoreCentralMealSource(source, foods, revision);
    await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,model,prompt_version,result_json,created_at,updated_at)
      VALUES(?,?,'recognize_photo',?,?,?,0,'cloud_sync','cloud_sync',?,?,?)
      ON CONFLICT(id) DO UPDATE SET state=excluded.state,updated_at=excluded.updated_at,
        result_json=COALESCE(excluded.result_json,ai_jobs.result_json)
      WHERE ai_jobs.model='cloud_sync' AND ai_jobs.meal_id=excluded.meal_id AND ai_jobs.photo_id=excluded.photo_id`,
    [jobId, `cloud_sync:${jobId}`, id, photoId, state, result, requiredNumber(source.created_at, 'source.created_at'), requiredNumber(source.updated_at, 'source.updated_at')]);
    const valid = await tx.getFirstAsync('SELECT 1 FROM ai_jobs WHERE id=? AND meal_id=? AND photo_id=?', [jobId, id, photoId]);
    if (!valid) throw new Error('远端食物来源与本机任务不一致');
  }

  for (const food of foods) {
    if (requiredString(food.meal_id, 'food.meal_id') !== id) throw new Error('远端食物来源不一致');
    await tx.runAsync(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
      source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_photo_id,source_job_id,candidate_index,intake_ratio)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [requiredString(food.id, 'food.id'), id, requiredNumber(food.meal_revision, 'food.meal_revision'), requiredString(food.display_name, 'food.display_name'),
      requiredString(food.status, 'food.status'), requiredNumber(food.kcal_est, 'food.kcal_est'), requiredNumber(food.kcal_low, 'food.kcal_low'),
      requiredNumber(food.kcal_high, 'food.kcal_high'), requiredNumber(food.protein_g, 'food.protein_g'), requiredNumber(food.fat_g, 'food.fat_g'),
      requiredNumber(food.carbs_g, 'food.carbs_g'), requiredString(food.source_kind, 'food.source_kind'), requiredString(food.source_ref, 'food.source_ref'),
      requiredString(food.source_version, 'food.source_version'), optionalString(food.uncertainty_notes) ?? '', requiredNumber(food.updated_at, 'food.updated_at'),
      optionalString(food.source_photo_id), optionalString(food.source_job_id), optionalNumber(food.candidate_index), optionalNumber(food.intake_ratio) ?? 1]);
  }
  // A later revision can retire the food whose labels were restored on a prior pull.
  await tx.runAsync(`UPDATE ai_jobs SET result_json=NULL WHERE meal_id=? AND model='cloud_sync' AND result_json IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM food_items f WHERE f.meal_id=ai_jobs.meal_id AND f.meal_revision=?
      AND f.status='active' AND f.source_job_id=ai_jobs.id AND f.source_photo_id=ai_jobs.photo_id AND f.candidate_index=0)`,
  [id, revision]);
  // A deleted photo retires its restored labels even when its recorded nutrition still counts.
  await tx.runAsync(`UPDATE ai_jobs SET result_json=json_remove(result_json,'$.central_meal')
    WHERE meal_id=? AND model='cloud_sync'
      AND json_type(CASE WHEN json_valid(result_json) THEN result_json ELSE '{}' END,'$.central_meal')='object'
      AND EXISTS (SELECT 1 FROM meal_photos p WHERE p.meal_id=ai_jobs.meal_id AND p.id=ai_jobs.photo_id AND p.status='deleted')`,
  [id]);
  for (const correction of rows(payload.corrections)) {
    if (requiredString(correction.meal_id, 'correction.meal_id') !== id) throw new Error('远端纠正来源不一致');
    await tx.runAsync(`INSERT INTO meal_food_corrections(id,meal_id,food_id,display_name,portion_note,created_at,estimate_json,intake_ratio,linked_revision)
      VALUES(?,?,?,?,?,?,?,?,?)`,
    [requiredString(correction.id, 'correction.id'), id, optionalString(correction.food_id), optionalString(correction.display_name),
      optionalString(correction.portion_note) ?? '', requiredNumber(correction.created_at, 'correction.created_at'),
      correction.estimate == null ? null : json(correction.estimate), optionalNumber(correction.intake_ratio) ?? 1, optionalNumber(correction.linked_revision)]);
  }
  // A stale or conflicted snapshot can still contain foods from a photo already removed.
  for (const photoId of removedNutrition) {
    await retirePhotoNutrition(tx, id, revision, photoId, now);
    await clearRemovedPhotoResult(tx, id, photoId);
  }
  if (removedNutrition.size) await syncMealStatusFromJobs(tx, now, [id]);
}

async function applyDeleted(tx: SqlExecutor, entityType: SyncEntityType, id: string, now: number): Promise<void> {
  if (entityType === 'profile') {
    await tx.runAsync('DELETE FROM health_profiles WHERE id=?', [id]);
    await tx.runAsync("DELETE FROM app_settings WHERE key='health_profile_details_v1'");
  } else if (entityType === 'nutrition_plan') await tx.runAsync('DELETE FROM nutrition_plans WHERE id=?', [id]);
  else if (entityType === 'weight_entry') await tx.runAsync('UPDATE weight_entries SET deleted_at=?,updated_at=? WHERE id=? AND deleted_at IS NULL', [now, now, id]);
  else {
    await tx.runAsync(`UPDATE meals SET status='cancelled',deleted_at=COALESCE(deleted_at,?),updated_at=?,revision=revision+1,user_description=NULL
      WHERE id=?`, [now, now, id]);
    await tx.runAsync("UPDATE ai_jobs SET state='cancelled',locked_at=NULL,updated_at=? WHERE meal_id=? AND state NOT IN ('completed','cancelled')", [now, id]);
    await tx.runAsync('DELETE FROM meal_food_corrections WHERE meal_id=?', [id]);
    await tx.runAsync("UPDATE meal_photos SET status='deleted' WHERE meal_id=?", [id]);
  }
}

/** A pending local afterimage keeps its actual merge base; the remote snapshot is applied by a later ack/conflict. */
export async function applyRemoteRecord(
  tx: SqlExecutor, record: SyncRecord, now: number, force = false, rejectedMealAttempt?: Record<string, unknown>,
  photoFileMatches?: PhotoFileMatches,
): Promise<boolean> {
  const rejectedPhotoIds = new Set<string>();
  // Only an unchanged push receipt can undo its own photo tombstone. Older pulls
  // or a receipt for a superseded operation must not restore a locally deleted photo.
  if (rejectedMealAttempt && record.entity_type === 'meal' && !record.deleted) {
    const rejected = rows(rejectedMealAttempt.photos).filter(photo => photo.status === 'deleted' && object(photo).nutrition_deleted === true);
    const kept = new Set(rows(record.payload?.photos).filter(photo => photo.status !== 'deleted').map(photo => photo.id));
    for (const photo of rejected) if (typeof photo.id === 'string' && kept.has(photo.id)) rejectedPhotoIds.add(photo.id);
  }
  const version = await tx.getFirstAsync<{ revision: number }>('SELECT revision FROM sync_entity_versions WHERE entity_type=? AND entity_id=?', [record.entity_type, record.entity_id]);
  const localRevision = version?.revision ?? 0;
  if (localRevision > record.revision || (localRevision === record.revision && !rejectedPhotoIds.size)) return false;
  const pending = await tx.getFirstAsync('SELECT 1 FROM sync_outbox WHERE entity_type=? AND entity_id=?', [record.entity_type, record.entity_id]);
  if (pending && !force) return false;
  if (record.deleted) await applyDeleted(tx, record.entity_type, record.entity_id, now);
  else {
    const payload = object(record.payload);
    if (intBoolean(payload.schema_version) !== 1 && payload.schema_version !== 1) throw new Error('不支持的同步数据结构');
    if (record.entity_type === 'meal') await applyMeal(tx, record.entity_id, payload, now, rejectedPhotoIds, photoFileMatches);
    else if (record.entity_type === 'profile') {
      const profile = object(payload.profile);
      if (requiredString(profile.id, 'profile.id') !== record.entity_id) throw new Error('远端档案标识不一致');
      await tx.runAsync(`INSERT INTO health_profiles(id,revision,input_json,eligibility_status,updated_at) VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,input_json=excluded.input_json,eligibility_status=excluded.eligibility_status,updated_at=excluded.updated_at`,
      [record.entity_id, requiredNumber(profile.revision, 'profile.revision'), requiredString(profile.input_json, 'profile.input_json'),
        requiredString(profile.eligibility_status, 'profile.eligibility_status'), requiredNumber(profile.updated_at, 'profile.updated_at')]);
      if (payload.details == null) await tx.runAsync("DELETE FROM app_settings WHERE key='health_profile_details_v1'");
      else await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('health_profile_details_v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [json(payload.details)]);
      if (payload.onboarding_seen === true) await tx.runAsync("INSERT INTO app_settings(key,value) VALUES('health_onboarding_seen','1') ON CONFLICT(key) DO UPDATE SET value='1'");
    } else if (record.entity_type === 'nutrition_plan') {
      const plan = object(payload.plan);
      if (requiredString(plan.id, 'plan.id') !== record.entity_id) throw new Error('远端计划标识不一致');
      await tx.runAsync(`INSERT INTO nutrition_plans(id,effective_at,confirmed_at,kcal_target,protein_g,fat_g,carbs_g,method_version,profile_revision,input_json,calculation_json,version,previous_plan_id,created_at,confirmation_kind)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET effective_at=excluded.effective_at,confirmed_at=excluded.confirmed_at,
        kcal_target=excluded.kcal_target,protein_g=excluded.protein_g,fat_g=excluded.fat_g,carbs_g=excluded.carbs_g,method_version=excluded.method_version,
        profile_revision=excluded.profile_revision,input_json=excluded.input_json,calculation_json=excluded.calculation_json,version=excluded.version,
        previous_plan_id=excluded.previous_plan_id,created_at=excluded.created_at,confirmation_kind=excluded.confirmation_kind`,
      [record.entity_id, requiredNumber(plan.effective_at, 'plan.effective_at'), optionalNumber(plan.confirmed_at), requiredNumber(plan.kcal_target, 'plan.kcal_target'),
        requiredNumber(plan.protein_g, 'plan.protein_g'), requiredNumber(plan.fat_g, 'plan.fat_g'), requiredNumber(plan.carbs_g, 'plan.carbs_g'),
        requiredString(plan.method_version, 'plan.method_version'), optionalNumber(plan.profile_revision), optionalString(plan.input_json),
        optionalString(plan.calculation_json), optionalNumber(plan.version), optionalString(plan.previous_plan_id), optionalNumber(plan.created_at), optionalString(plan.confirmation_kind)]);
    } else {
      const weight = object(payload.weight);
      if (requiredString(weight.id, 'weight.id') !== record.entity_id) throw new Error('远端体重标识不一致');
      await tx.runAsync(`INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at,deleted_at) VALUES(?,?,?,?,?,?,NULL)
        ON CONFLICT(id) DO UPDATE SET measured_at=excluded.measured_at,weight_kg=excluded.weight_kg,source=excluded.source,created_at=excluded.created_at,updated_at=excluded.updated_at,deleted_at=NULL`,
      [record.entity_id, requiredNumber(weight.measured_at, 'weight.measured_at'), requiredNumber(weight.weight_kg, 'weight.weight_kg'),
        requiredString(weight.source, 'weight.source'), requiredNumber(weight.created_at, 'weight.created_at'), requiredNumber(weight.updated_at, 'weight.updated_at')]);
    }
  }
  await tx.runAsync(`INSERT INTO sync_entity_versions(entity_type,entity_id,revision,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(entity_type,entity_id) DO UPDATE SET revision=excluded.revision,updated_at=excluded.updated_at`,
  [record.entity_type, record.entity_id, record.revision, now]);
  return true;
}

export class RemoteRecordDependencyError extends Error {
  readonly recordIds: string[];
  constructor(recordIds: string[]) {
    super(`远端营养计划依赖未满足: ${recordIds.join(',')}`);
    this.name = 'RemoteRecordDependencyError';
    this.recordIds = recordIds;
  }
}

/** 返回当前阻止写入的依赖记录；可以安全写入时返回 null。 */
async function remoteDependency(tx: SqlExecutor, record: SyncRecord): Promise<string | null> {
  if (record.entity_type !== 'nutrition_plan') return null;
  const version = await tx.getFirstAsync<{ revision: number }>('SELECT revision FROM sync_entity_versions WHERE entity_type=? AND entity_id=?', [record.entity_type, record.entity_id]);
  if ((version?.revision ?? 0) >= record.revision) return null;
  if (record.deleted) {
    const child = await tx.getFirstAsync<{ id: string }>('SELECT id FROM nutrition_plans WHERE previous_plan_id=? LIMIT 1', [record.entity_id]);
    return child ? record.entity_id : null;
  }
  const parentId = optionalString(object(object(record.payload).plan).previous_plan_id);
  if (!parentId) return null;
  if (parentId === record.entity_id) throw new Error('远端营养计划不能以自身为父记录');
  const parent = await tx.getFirstAsync('SELECT 1 FROM nutrition_plans WHERE id=?', [parentId]);
  return parent ? null : parentId;
}

/** 按依赖顺序应用一批远端记录；依赖最终未满足时由调用方回滚整个事务。 */
export async function applyRemoteRecords(tx: SqlExecutor, records: readonly SyncRecord[], now: number): Promise<boolean> {
  const deferred: SyncRecord[] = [];
  let applied = false;
  const flush = async () => {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (let index = 0; index < deferred.length;) {
        const record = deferred[index]!;
        if (await remoteDependency(tx, record) !== null) { index++; continue; }
        if (await applyRemoteRecord(tx, record, now)) applied = true;
        deferred.splice(index, 1);
        progressed = true;
      }
    }
  };
  for (const record of records) {
    if (await remoteDependency(tx, record) !== null) { deferred.push(record); continue; }
    if (await applyRemoteRecord(tx, record, now)) applied = true;
    await flush();
  }
  await flush();
  if (deferred.length) throw new RemoteRecordDependencyError(deferred.map(record => record.entity_id));
  return applied;
}

export async function withRemoteApplyGuard(tx: SqlExecutor, work: () => Promise<void>): Promise<void> {
  await tx.runAsync('UPDATE sync_state SET applying_remote=1 WHERE id=1');
  try { await work(); }
  finally { await tx.runAsync('UPDATE sync_state SET applying_remote=0 WHERE id=1'); }
}

export async function saveWeightEntry(db: SqlDatabaseSource, input: { id: string; measuredAt: number; weightKg: number; now: number; source?: 'profile' | 'manual' }): Promise<void> {
  await createDatabaseScope(db).runAsync(`INSERT INTO weight_entries(id,measured_at,weight_kg,source,created_at,updated_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET measured_at=excluded.measured_at,weight_kg=excluded.weight_kg,source=excluded.source,updated_at=excluded.updated_at,deleted_at=NULL`,
  [input.id, input.measuredAt, input.weightKg, input.source ?? 'manual', input.now, input.now]);
}

export function listWeightHistory(db: SqlDatabaseSource): Promise<Row[]> {
  return createDatabaseScope(db).getAllAsync<Row>('SELECT * FROM weight_entries WHERE deleted_at IS NULL ORDER BY measured_at DESC,id DESC');
}
