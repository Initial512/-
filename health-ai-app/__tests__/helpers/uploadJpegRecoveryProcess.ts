import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVisionGateway } from '../../src/application/accounts/visionGateway.ts';
import { clearAllData, resumeDataClear } from '../../src/application/clearData.ts';
import { runPendingJobs } from '../../src/application/jobRunner.ts';
import { submitPhoto } from '../../src/application/submitPhoto.ts';
import { cleanupUploadJpeg, prepareCachedImage } from '../../src/infrastructure/photos/preparedImageCache.ts';
import { nodeFileOps, openNodeDb, VALID_RECOGNITION } from './nodeAdapters.ts';

const [phase, root] = process.argv.slice(2);
assert.ok(root && (phase === 'clear' || phase === 'resume'));
const documents = join(root, 'documents');
const temporary = join(root, 'cache', 'ImageManipulator');
const jpegPath = join(temporary, 'old-upload.jpg');
if (phase === 'clear') await mkdir(temporary, { recursive: true });
const db = await openNodeDb(join(root, 'health.sqlite'));
const events: unknown[] = [];
let denyDelete = true;
const progress = async () => (await db.db.getFirstAsync<{ completed: number }>(
  'SELECT completed FROM data_clear_progress WHERE id=1'))?.completed ?? null;
const bytesOnDisk = async (path: string) => stat(path).then(s => s.size, error => {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
  throw error;
});
const removeTemp = async (path: string) => {
  events.push({ step: 'delete-attempt', completed: await progress(), bytes: await bytesOnDisk(path), denied: denyDelete });
  if (denyDelete) throw new Error('injected JPEG delete failure');
  await rm(path, { force: true });
  events.push({ step: 'delete-verified', completed: await progress(), bytes: await bytesOnDisk(path) });
};
const files = {
  ...nodeFileOps(documents),
  async clearTemporaryCache() {
    for (const name of await readdir(temporary)) {
      if (name.endsWith('.jpg')) await removeTemp(join(temporary, name));
    }
    if ((await readdir(temporary)).some(name => name.endsWith('.jpg'))) throw new Error('old JPEG still present');
  },
};
const deps = {
  db: db.db, files, now: Date.now, newId: randomUUID, tzOffsetMin: () => 480, isOnline: async () => true,
  visionGateway: createVisionGateway(() => 'fixture-account', async (path, body, method, _signal, onHttpStart) => {
    assert.equal(method, 'POST');
    assert.equal(path, '/v1/ai/recognitions');
    events.push({ step: 'POST', operationId: (body as { operation_id: string }).operation_id });
    onHttpStart?.();
    return { state: 'succeeded', result: { content: VALID_RECOGNITION } };
  }),
  prepareImage: (uri: string) => prepareCachedImage(uri, async () => {
    const photo = await readFile(uri);
    assert.equal(photo.readUInt16BE(0), 0xffd8);
    await writeFile(jpegPath, photo);
    events.push({ step: 'temp-written', bytes: photo.length });
    await cleanupUploadJpeg(jpegPath, () => removeTemp(jpegPath));
    return { base64: photo.toString('base64'), sha256: createHash('sha256').update(photo).digest('hex'), width: 1280, height: 960 };
  }),
};
const snapshot = async (step: string) => {
  events.push({ step, completed: await progress(), jpegBytes: await bytesOnDisk(jpegPath),
    photos: await files.listAllPhotos(), meals: (await db.db.getAllAsync('SELECT id FROM meals')).length });
};
const attempt = async (step: string, clear: () => Promise<unknown>) => {
  try {
    await clear();
    events.push({ step, result: 'success' });
  } catch (error) { events.push({ step, result: 'error', message: (error as Error).message }); }
  await snapshot(step + ':after');
};

try {
  if (phase === 'clear') {
    const sourceUri = fileURLToPath(new URL('../fixtures/meal-benchmark/two-dumplings.jpg', import.meta.url));
    const saved = await submitPhoto(deps, { clientOpId: randomUUID(), sourceUri, captureSource: 'camera', width: 1280, height: 960 });
    assert.ok(saved.jobId);
    assert.equal((await runPendingJobs(deps, { trigger: 'manual', targetJobId: saved.jobId })).completed, 1);
    await attempt('clear', () => clearAllData(deps));
  } else {
    await snapshot('reopened');
    await attempt('resume-denied', () => resumeDataClear(deps));
    denyDelete = false;
    await attempt('resume-retry', () => resumeDataClear(deps));
  }
  process.stdout.write(JSON.stringify({ pid: process.pid, asyncContext: typeof process.getBuiltinModule === 'function', events }) + '\n');
} finally { db.close(); }
