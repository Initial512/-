/**
 * 第七批 C6/C7：冷启动合成数据（只用假食物与合成纯色 JPEG，不读取任何真实照片）。
 * 用法：node --disable-warning=ExperimentalWarning scripts/perf/c6c7-seed.ts <餐数> <输出目录> [nowMs] [tzOffsetMin]
 * 产物：<输出目录>/files/SQLite/health_data.sqlite 与 <输出目录>/files/photos/**，结构与 App 私有目录一致。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { computeStatisticsDate } from '../../src/domain/time/statisticsDate.ts';
import { APPEND_PREFIX } from '../../src/domain/meals/appendOperation.ts';
import { migrate } from '../../src/infrastructure/persistence/migrations.ts';
import { createSerializedDatabase, type SqlExecutor, type SqlValue } from '../../src/infrastructure/persistence/sqlDatabase.ts';
import { confirmNutritionPlan, prepareNutritionPlan, saveHealthProfile } from '../../src/infrastructure/persistence/healthRepository.ts';

const MAIN = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwC9RRRXinCFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAf/9k=', 'base64');
const THUMB = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDXooor509kKKKKACiiigAooooA/9k=', 'base64');
const SHA = '0'.repeat(64);
const HOUR = 3_600_000;

export const recognition = (name: string, kcal: number) => JSON.stringify({
  food_items: [{
    display_name: name, visual_evidence: '合成测试数据', estimated_portion_g: 150, portion_lower_g: 110, portion_upper_g: 200,
    preparation: '熟制', possible_hidden_ingredients: [], needs_user_confirmation: false,
    kcal, protein_g: 4, fat_g: 1, carbs_g: 40,
    portion: { group: 'a', region: '主盘', scope: 'meal', kind: 'staple', size: 'medium', basis: '合成' },
  }],
  shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: ['合成测试数据'],
});

export interface SeedSummary {
  meals: number; liveMeals: number; deletedMeals: number; legacyTombstones: number; jobs: number; appendJobs: number;
  pendingAppends: number; photoFiles: number; orphanFiles: number; tmpFiles: number; queuedMeals: number; staleProcessing: number;
  todayKcal: number; statisticsDate: string;
}

function rawExecutor(raw: DatabaseSync): SqlExecutor {
  return {
    execAsync: async (sql) => { raw.exec(sql); },
    runAsync: async (sql, params: SqlValue[] = []) => ({ changes: Number(raw.prepare(sql).run(...params).changes) }),
    getFirstAsync: async <T>(sql: string, params: SqlValue[] = []) => (raw.prepare(sql).get(...params) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as T[],
  };
}

const pad = (n: number) => String(n).padStart(6, '0');

export async function seedColdStart(size: number, out: string, now = Date.now(), tz = 480): Promise<SeedSummary> {
  if (!Number.isSafeInteger(size) || size < 20 || size > 20000) throw new Error('合成餐数须在20–20000之间');
  if (existsSync(out)) throw new Error('输出目录已存在；为避免覆盖数据，请指定全新目录');
  const sqliteDir = join(out, 'files', 'SQLite');
  const photoDir = join(out, 'files', 'photos');
  mkdirSync(sqliteDir, { recursive: true });
  mkdirSync(join(photoDir, 'tmp'), { recursive: true });
  const raw = new DatabaseSync(join(sqliteDir, 'health_data.sqlite'));
  const db = createSerializedDatabase(rawExecutor(raw));
  await migrate(db, now);
  const profile = await saveHealthProfile(db, { age: 30, heightCm: 172, weightKg: 66, sex: 'male', activity: 'moderate', goal: 'maintain', healthScope: 'general' }, null, now);
  const plan = await prepareNutritionPlan(db, 'plan-seed', profile.revision, now);
  await confirmNutritionPlan(db, plan.id, now);

  const s: SeedSummary = { meals: 0, liveMeals: 0, deletedMeals: 0, legacyTombstones: 0, jobs: 0, appendJobs: 0, pendingAppends: 0,
    photoFiles: 0, orphanFiles: 0, tmpFiles: 0, queuedMeals: 0, staleProcessing: 0, todayKcal: 0, statisticsDate: computeStatisticsDate(now, tz) };
  const insMeal = raw.prepare(`INSERT INTO meals(id,client_op_id,captured_at_utc,local_tz_offset_min,statistics_date,meal_type,status,revision,created_at,updated_at,deleted_at,user_description)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insPhoto = raw.prepare(`INSERT INTO meal_photos(id,meal_id,relative_path,sha256,byte_size,capture_source,status,created_at) VALUES (?,?,?,?,?,?,?,?)`);
  const insJob = raw.prepare(`INSERT INTO ai_jobs(id,idempotency_key,kind,meal_id,photo_id,state,attempts,prompt_version,result_json,raw_content_excerpt,locked_at,created_at,updated_at)
    VALUES (?,?,'recognize_photo',?,?,?,?,?,?,?,?,?,?)`);
  const insFood = raw.prepare(`INSERT INTO food_items(id,meal_id,meal_revision,display_name,status,kcal_est,kcal_low,kcal_high,protein_g,fat_g,carbs_g,
    source_kind,source_ref,source_version,uncertainty_notes,updated_at,source_job_id,source_photo_id,candidate_index) VALUES (?,?,?,?,?,?,?,?,4,1,40,'ai_fallback',?,'fixture','[]',?,?,?,0)`);
  const writePhoto = (rel: string) => {
    writeFileSync(join(out, 'files', ...rel.split('/')), MAIN);
    writeFileSync(join(out, 'files', ...rel.replace(/\.jpg$/, '.thumb.jpg').split('/')), THUMB);
    s.photoFiles += 2;
  };
  const deleted = Math.max(2, Math.round(size * 0.05));
  const legacy = Math.max(1, Math.round(deleted * 0.05));
  const withChildren = Math.max(1, Math.round(deleted * 0.15));
  raw.exec('BEGIN');
  for (let i = 0; i < size + deleted; i++) {
    const id = `m-${pad(i)}`;
    const captured = now - 2 * HOUR - (i % size) * 6 * HOUR;
    const date = computeStatisticsDate(captured, tz);
    const isDeleted = i >= size;
    const k = i - size;
    const photoId = `photo-${pad(i)}`;
    const rel = `photos/${photoId}.jpg`;
    const kcal = 300 + (i % 7) * 10;
    if (!isDeleted) {
      const failed = i % 100 === 37;
      const queued = i === 5 || i === 9;
      const stale = i === 13 || i === 17;
      const append = i % 10 === 3;
      const pending = append && i < 40 && i % 20 === 3; // 两条旧版本遗留的「待确认新增食物」
      const revision = append && !pending ? 2 : 1;
      const status = failed ? 'failed_final' : queued ? 'queued' : stale ? 'processing' : 'completed';
      insMeal.run(id, `op-${id}`, captured, tz, date, null, status, revision, captured, captured, null, null);
      insPhoto.run(photoId, id, rel, SHA, MAIN.length, 'camera', 'local_saved', captured);
      writePhoto(rel);
      const jobState = failed ? 'failed_final' : queued ? 'queued' : stale ? 'processing' : 'completed';
      insJob.run(`j-${id}`, `recognize_photo:${photoId}:fixture`, id, photoId, jobState, failed || stale ? 1 : 0, 'fixture',
        failed || queued || stale ? null : recognition('合成米饭', kcal), null, stale ? now - 10 * 60_000 : null, captured, captured);
      s.jobs++;
      if (queued) s.queuedMeals++;
      if (stale) s.staleProcessing++;
      if (!failed && !queued && !stale) {
        insFood.run(`f-${id}`, id, revision, '合成米饭', 'active', kcal, kcal - 40, kcal + 40, 'fixture', captured, `j-${id}`, photoId);
        if (date === s.statisticsDate) s.todayKcal += kcal;
      }
      if (append) {
        const appendPhoto = `photo-a${pad(i)}`;
        const appendRel = `photos/${appendPhoto}.jpg`;
        insPhoto.run(appendPhoto, id, appendRel, SHA, MAIN.length, 'library', 'local_saved', captured + 1);
        writePhoto(appendRel);
        const result = JSON.parse(recognition('合成青菜', 80));
        result.append_review = pending ? { status: 'pending', baseRevision: 1 } : { status: 'accepted', baseRevision: 1, selectedIndices: [0] };
        insJob.run(`ja-${id}`, `${APPEND_PREFIX}${appendPhoto}`, id, appendPhoto, 'completed', 1, 'fixture', JSON.stringify(result), null, null, captured + 1, captured + 1);
        s.jobs++; s.appendJobs++;
        if (pending) s.pendingAppends++;
        else {
          insFood.run(`ja-${id}:0`, id, 2, '合成青菜', 'active', 80, 60, 100, 'fixture', captured + 1, `ja-${id}`, appendPhoto);
          raw.prepare(`UPDATE food_items SET status='deleted' WHERE id=?`).run(`f-${id}`);
          insFood.run(`ja-${id}:copy:f-${id}`, id, 2, '合成米饭', 'active', kcal, kcal - 40, kcal + 40, 'fixture', captured + 1, `j-${id}`, photoId);
          if (date === s.statisticsDate) s.todayKcal += 80;
        }
      }
      s.liveMeals++;
    } else {
      // 已删除餐食：大部分子行已被保留策略回收；少量仍有子行；少量来自旧版本，说明与任务文本尚未清除。
      const isLegacy = k < legacy;
      const hasChildren = isLegacy || k < legacy + withChildren;
      const deletedAt = now - 3 * 24 * HOUR - k * HOUR;
      insMeal.run(id, `op-${id}`, captured, tz, date, null, 'cancelled', 2, captured, deletedAt, deletedAt, isLegacy ? '合成说明文字' : null);
      if (hasChildren) {
        insPhoto.run(photoId, id, rel, SHA, MAIN.length, 'camera', 'deleted', captured);
        const result = JSON.parse(recognition('合成面条', kcal));
        if (isLegacy) result.task_description = '合成任务说明';
        insJob.run(`j-${id}`, `recognize_photo:${photoId}:fixture`, id, photoId, 'completed', 1, 'fixture', JSON.stringify(result),
          isLegacy ? '合成失败摘录' : null, null, captured, deletedAt);
        s.jobs++;
      }
      if (isLegacy) s.legacyTombstones++;
      s.deletedMeals++;
    }
    s.meals++;
  }
  raw.exec('COMMIT');
  // 崩溃残留：photos/ 下未被引用的主图与缩略图、photos/tmp 下复制后未压缩的原图。
  for (let i = 0; i < 3; i++) { writePhoto(`photos/orphan-${pad(i)}.jpg`); s.photoFiles -= 2; s.orphanFiles += 2; }
  for (let i = 0; i < 2; i++) { writeFileSync(join(photoDir, 'tmp', `tmp-${pad(i)}.jpg`), MAIN); s.tmpFiles++; }
  raw.prepare(`INSERT INTO app_settings(key,value) VALUES('meal_retention_last_run_v1',?)`).run(String(now - 24 * HOUR));
  raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  raw.exec('PRAGMA journal_mode=DELETE');
  raw.close();
  return s;
}

if (import.meta.main) {
  const [size, out, nowArg, tzArg] = process.argv.slice(2);
  const summary = await seedColdStart(Number(size), out!, nowArg ? Number(nowArg) : Date.now(), tzArg ? Number(tzArg) : 480);
  process.stdout.write(JSON.stringify(summary) + '\n');
}
