import type { AppDeps } from '../../src/application/deps.ts';
import { loadLocalSnapshot } from '../../src/application/homeSnapshot.ts';
import { createMealDetailReader } from '../../src/application/mealDetail.ts';
import { createRecordsDataSource } from '../../src/application/recordsData.ts';
import { completeJob, listActiveMeals } from '../../src/infrastructure/persistence/mealRepository.ts';
import { migrate } from '../../src/infrastructure/persistence/migrations.ts';
import { createSerializedDatabase, type SqlDatabase, type SqlExecutor } from '../../src/infrastructure/persistence/sqlDatabase.ts';
import { createApiKeyStore } from '../../src/infrastructure/secrets/apiKeyStore.ts';

const DAY = '2026-11-20';
const NOW = Date.UTC(2026, 10, 20, 12);
const DETAIL = 'm-0';
const recognition = JSON.stringify({
  food_items: [
    {
      display_name: '米饭',
      visual_evidence: '白色米饭，位于餐盘左侧',
      estimated_portion_g: 150,
      portion_lower_g: 110,
      portion_upper_g: 200,
      preparation: '熟制',
      possible_hidden_ingredients: [],
      needs_user_confirmation: false,
      kcal: 195,
      protein_g: 4,
      fat_g: 0.4,
      carbs_g: 42,
      portion: { group: 'a', region: '主盘', scope: 'meal', kind: 'staple', size: 'medium', basis: '按碗和盛装深度估算' },
    },
  ],
  shared_plate_or_portion_ambiguous: false,
  unreliable_image: false,
  uncertainty_notes: ['缺乏可验证的尺寸参照'],
});

type Open = (name: string) => Promise<{ sql: SqlExecutor; close: () => Promise<void> }>;
type Measurements = { queue: number[]; sql: number[]; firstReadWait: number[]; readQueued: boolean };
const measurements = (): Measurements => ({ queue: [], sql: [], firstReadWait: [], readQueued: false });

function meter(sql: SqlExecutor) {
  let sample: Measurements | undefined;
  let active = false;
  const pending: { start: number; firstRead: boolean }[] = [];
  const instrumented = new Proxy(sql, {
    get(target, key: keyof SqlExecutor) {
      return async (...args: unknown[]) => {
        const start = performance.now();
        if (!active) {
          active = true;
          const operation = pending.shift();
          if (sample && operation) {
            sample.queue.push(start - operation.start);
            if (operation.firstRead) sample.firstReadWait.push(start - operation.start);
          }
        }
        try { return await Reflect.apply(target[key], target, args); }
        finally { sample?.sql.push(performance.now() - start); }
      };
    },
  });
  const db = new Proxy<SqlDatabase>(createSerializedDatabase(instrumented), {
    get(target, key: keyof SqlDatabase) {
      return (...args: unknown[]) => {
        const read = key === 'getFirstAsync' || key === 'getAllAsync' || key === 'readTransaction';
        const firstRead = !!sample && read && !sample.readQueued;
        if (sample && firstRead) sample.readQueued = true;
        pending.push({ start: performance.now(), firstRead });
        const operation = Reflect.apply(target[key], target, args) as Promise<unknown>;
        // This handler runs before the next queue entry starts, including after a rejection.
        void operation.then(() => { active = false; }, () => { active = false; });
        return operation;
      };
    },
  });
  return { db, measure(value?: Measurements) { sample = value; } };
}

function percentiles(values: number[]) {
  values.sort((left, right) => left - right);
  return [0.5, 0.95].map((p) => Number(values[Math.ceil(values.length * p) - 1]!.toFixed(4)));
}

async function seed(db: SqlDatabase, size: number, result: string) {
  await db.transaction(async (tx) => {
    await tx.runAsync(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i+1<?)
      INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,status,created_at,updated_at)
      SELECT 'm-'||i,'op-'||i,?-i*21600000,0,date(?, '-'||(i/4)||' days'),'completed',?,? FROM n`,
      [size, NOW, DAY, NOW, NOW]);
    await tx.execAsync(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at)
      SELECT 'p-'||id,id,'photos/'||id||'.jpg',printf('%064d',0),100,'camera','local_saved',created_at FROM meals`);
    await tx.runAsync(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,prompt_version,result_json,created_at,updated_at)
      SELECT 'j-'||id,'recognize_photo:'||id,'recognize_photo',id,'p-'||id,'completed','fixture',?,created_at,updated_at FROM meals`,
      [result]);
    await tx.execAsync(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,
      protein_g,fat_g,carbs_g,source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_job_id,source_photo_id,candidate_index)
      SELECT 'f-'||id,id,revision,'米饭','active',195,160,210,4,0.4,42,'ai_fallback','fixture','fixture','[]',updated_at,'j-'||id,'p-'||id,0 FROM meals`);
  });
}

export async function runSqliteReadBenchmark(open: Open, samples = 120) {
  const rows = [];
  for (const size of [400, 4000, 20000]) {
    const cold = { fresh: [] as number[], reopen: [] as number[] };
    for (let index = 0; index < 12; index++) {
      const name = `sqlite-c2-${size}-cold-${index}.sqlite`;
      for (const mode of ['fresh', 'reopen'] as const) {
        const start = performance.now();
        const { sql, close } = await open(name);
        try {
          await migrate(createSerializedDatabase(sql), NOW);
          cold[mode].push(performance.now() - start);
        } finally { await close(); }
      }
    }

    const { sql, close } = await open(`sqlite-c2-${size}.sqlite`);
    const { db, measure } = meter(sql);
    let errors = 0;
    try {
      await migrate(db, NOW);
      await seed(db, size, recognition);
      const deps: AppDeps = {
        db, now: () => NOW, tzOffsetMin: () => 0, isOnline: async () => false,
        files: {} as AppDeps['files'], newId: () => { throw new Error('benchmark is read-only at the application layer'); },
        prepareImage: async () => { throw new Error('benchmark has no images'); },
        fetchImpl: async () => { throw new Error('benchmark has no network'); },
        keys: createApiKeyStore({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }),
      };
      const detail = createMealDetailReader({ ...deps, verifiedKeyInstance: async () => null });
      const records = createRecordsDataSource(deps);
      const pages = {
        home: async () => { if ((await loadLocalSnapshot(deps, false)).retry) errors++; },
        detail: async () => {
          const view = await detail.read(DETAIL);
          if (view.degraded || view.meal?.nutrition?.kcal !== 195 || view.photoCount !== 1) errors++;
        },
        records: async () => {
          const [day, dates] = await Promise.all([records.loadDashboard(DAY), records.listRecordDates(DAY)]);
          if (day.meals.length !== 4 || dates.length !== size / 4) errors++;
        },
        diagnosticList: async () => { if ((await listActiveMeals(db)).length !== 50) errors++; },
      };
      const stats: Record<string, number[]> = {};
      const jobs = ['m-4', 'm-8', 'm-12'];
      const marks = jobs.map(() => '?').join(',');
      for (const mode of ['idle', 'recognition'] as const) {
        for (const [page, read] of Object.entries(pages)) {
          const elapsed: number[] = [];
          const recorded = measurements();
          for (let iteration = -12; iteration < samples; iteration++) {
            if (mode === 'recognition') {
              await db.transaction(async (tx) => {
                await tx.runAsync(`DELETE FROM food_items WHERE meal_id IN (${marks})`, jobs);
                await tx.runAsync(`UPDATE ai_jobs SET state='processing' WHERE meal_id IN (${marks})`, jobs);
              });
            }
            recorded.readQueued = false;
            if (iteration >= 0) measure(recorded);
            const writes = mode === 'recognition' ? jobs.map((id) => completeJob(db, {
              jobId: `j-${id}`, now: NOW, httpStatus: 200, model: null, finishReason: null,
              promptTokens: null, completionTokens: null, totalTokens: null, latencyMs: 0, resultJson: recognition,
            })) : [];
            const start = performance.now();
            await read();
            if (iteration >= 0) elapsed.push(performance.now() - start);
            if ((await Promise.all(writes)).some((outcome) => outcome !== 'committed')) errors++;
            measure();
          }
          for (const [metric, values] of Object.entries({ elapsed, queue: recorded.queue, sql: recorded.sql, firstReadWait: recorded.firstReadWait })) {
            stats[`${mode}.${page}.${metric}`] = percentiles(values);
          }
        }
      }
      const version = await db.getFirstAsync<{ v: string }>('SELECT sqlite_version() AS v');
      rows.push({ size, samples, sqlite: version?.v, errors, coldFresh: percentiles(cold.fresh), coldReopen: percentiles(cold.reopen), stats });
    } finally { await close(); }
  }
  return rows;
}
