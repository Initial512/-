import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('DatePickerSheet dayCircle stays circular for selected and today states', () => {
  const src = readFileSync(new URL('../src/features/records/DatePickerSheet.tsx', import.meta.url), 'utf8');
  assert.match(src, /dayCircle:\s*\{[^}]*borderRadius:\s*20/);
  assert.match(src, /dayCircle:\s*\{[^}]*overflow:\s*'hidden'/);
  assert.match(src, /dayCircle:\s*\{[^}]*flexShrink:\s*0/);
  assert.match(src, /d === choice \? \{[^}]*borderRadius:\s*20/);
  assert.match(src, /d === today \? \{[^}]*borderRadius:\s*20/);
});
