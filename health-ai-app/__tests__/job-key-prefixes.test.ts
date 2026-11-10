import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { APPEND_PREFIX } from '../src/domain/meals/appendOperation.ts';
import { REPLACE_PREFIX } from '../src/domain/meals/replaceOperation.ts';
import { retiredReplaceJob } from '../src/infrastructure/persistence/jobFilters.ts';
import { activeResultJson } from '../src/infrastructure/persistence/sqlFragments.ts';

test('任务键前缀只在 domain 常量里写一次，SQL 片段展开后仍是真实前缀', () => {
  assert.equal(APPEND_PREFIX, 'append_photo:v1:');
  assert.equal(REPLACE_PREFIX, 'replace_photo:v1:');
  assert.match(retiredReplaceJob('j'), /j\.idempotency_key LIKE 'replace_photo:v1:%'/);
  const active = activeResultJson('m');
  assert.match(active, /NOT LIKE 'replace_photo:v1:%'/);
  assert.match(active, /NOT LIKE 'append_photo:v1:%'/);
  assert.doesNotMatch(active + retiredReplaceJob('j'), /\$\{/);
  const dir = new URL('../src/infrastructure/persistence/', import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.ts'))) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(src, /'(append|replace)_photo:v1:/, `${file} 不应再硬编码任务键前缀`);
  }
});
