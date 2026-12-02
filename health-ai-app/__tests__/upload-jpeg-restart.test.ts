import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeTempDir } from './helpers/nodeAdapters.ts';

type Event = { step: string; result?: string; message?: string; completed?: number; bytes?: number | null; jpegBytes?: number | null; photos?: string[]; meals?: number; denied?: boolean };
type Run = { pid: number; asyncContext: boolean; events: Event[] };

test('fresh process never marks data clear complete while its old upload JPEG survives', t => {
  const shared = makeTempDir('upload-jpeg-restart-');
  t.after(shared.cleanup);
  const file = (name: string) => fileURLToPath(new URL('./helpers/' + name, import.meta.url));
  const processRun = (phase: 'clear' | 'resume'): Run => JSON.parse(execFileSync(process.execPath, [
    '--import', file('externalNetworkGuard.cjs'), '--disable-warning=ExperimentalWarning',
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', file('uploadJpegRecoveryProcess.ts'), phase, shared.dir,
  ], { encoding: 'utf8', timeout: 12000 }));

  const first = processRun('clear');
  const second = processRun('resume');
  t.diagnostic(JSON.stringify({ first, second }));
  const read = (run: Run, step: string) => run.events.find(event => event.step === step);
  assert.notEqual(first.pid, second.pid);
  assert.equal(first.asyncContext, process.env.QINGSHI_DISABLE_NODE_ASYNC_CONTEXT !== '1');
  assert.equal(second.asyncContext, first.asyncContext);
  const realSize = read(first, 'temp-written')?.bytes;
  assert.ok(realSize && realSize > 1000);
  assert.equal(first.events.filter(event => event.step === 'POST').length, 1);
  assert.equal(second.events.filter(event => event.step === 'POST').length, 0);
  assert.equal(read(first, 'clear')?.result, 'error');
  assert.match(read(first, 'clear')?.message ?? '', /照片清理待重试/);
  assert.deepEqual(read(first, 'clear:after'), { step: 'clear:after', completed: 0, jpegBytes: realSize, photos: [], meals: 0 });
  assert.deepEqual(read(second, 'reopened'), { step: 'reopened', completed: 0, jpegBytes: realSize, photos: [], meals: 0 });
  assert.equal(read(second, 'resume-denied')?.result, 'error');
  assert.match(read(second, 'resume-denied')?.message ?? '', /照片清理待重试/);
  assert.deepEqual(read(second, 'resume-denied:after'), { step: 'resume-denied:after', completed: 0, jpegBytes: realSize, photos: [], meals: 0 });

  assert.deepEqual(second.events.filter(event => event.step === 'delete-attempt'), [
    { step: 'delete-attempt', completed: 0, bytes: realSize, denied: true },
    { step: 'delete-attempt', completed: 0, bytes: realSize, denied: false },
  ]);
  assert.deepEqual(read(second, 'delete-verified'), { step: 'delete-verified', completed: 0, bytes: null });
  assert.equal(read(second, 'resume-retry')?.result, 'success');
  assert.deepEqual(read(second, 'resume-retry:after'), { step: 'resume-retry:after', completed: 1, jpegBytes: null, photos: [], meals: 0 });
});
