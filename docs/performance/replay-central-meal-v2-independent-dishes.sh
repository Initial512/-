#!/usr/bin/env bash
set -euo pipefail

pin=a26a7b2687ab1dfa24bc59640657b857933a9bf5
archive=health-ai-app/artifacts/vision-ab-live-food100-2026-12-02/central-meal-v2-independent-dishes-2026-12-03
guard=./health-ai-app/__tests__/helpers/externalNetworkGuard.cjs
repo=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
common=$(git -C "$repo" rev-parse --path-format=absolute --git-common-dir)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/central-meal-v2-replay.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT

git clone --quiet --shared --no-checkout --template='' -- "$common" "$scratch/checkout"
cd "$scratch/checkout"
git -c core.hooksPath=/dev/null checkout --quiet --detach "$pin"
test "$(git rev-parse HEAD)" = "$pin"
test -z "$(git status --porcelain --untracked-files=all)"
printf 'Replay commit %s\n' "$pin"

references="$scratch/checkout/$archive/evidence/replay-dependencies.sha256"
awk '$2 != "README.md"' "$archive/SHA256SUMS" > "$scratch/preserved.sha256"
verify_evidence() {
  (cd "$archive" && shasum -a 256 -c SHA256SUMS)
  shasum -a 256 -c "$references"
  (cd "$repo/$archive" && shasum -a 256 -c "$scratch/preserved.sha256")
  (cd "$repo" && shasum -a 256 -c "$references")
}
verify_evidence > "$scratch/before.log"

node --import "$guard" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  "$archive/summarize.mjs" --prior-only > "$scratch/prior-validation.json"
cmp "$scratch/prior-validation.json" "$archive/evidence/prior-validation.json"
printf '%s\n' '--prior-only cmp prior-validation.json: 0'

node --import "$guard" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  "$archive/summarize.mjs" > "$scratch/comparison.json"
cmp "$scratch/comparison.json" "$archive/evidence/comparison.json"
printf '%s\n' 'Full replay cmp comparison.json: 0'

# Replay separate fixtures through the original script and client parser.
controls="${archive%/*}/offline-utensil-controls"
mkdir "$controls"
cp -R "$archive/." "$controls/"
node --import "$guard" --input-type=module - "$guard" "$archive" "$controls" <<'JS'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [guard, archive, controls] = process.argv.slice(2);
const fixtures = new Map([
  ['CN-015', { utensil: '白勺', analysis: '蓝边花纹碗中盛有面条和牛肉片，表面撒满葱花，碗里放着一把白勺。' }],
  ['HD-009', { utensil: '刀叉', analysis: '盘中左侧茄汁豆、中间薯条与上方香肠混放，右侧摆有刀叉。' }],
]);
const sha = data => createHash('sha256').update(data).digest('hex');
const journalPath = `${controls}/evidence/journal.jsonl`;
const events = readFileSync(journalPath, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line));
const byOperation = new Map(events.filter(row => row.event === 'attempt').map(row => [row.operation, row.caseId]));
let replaced = 0;
for (const event of events) {
  const fixture = fixtures.get(byOperation.get(event.operation));
  if (event.event !== 'result' || !fixture) continue;
  const envelope = JSON.parse(Buffer.from(event.rawBodyBase64, 'base64'));
  const { message } = envelope.choices[0];
  message.content = JSON.stringify({ ...JSON.parse(message.content), analysis: fixture.analysis });
  const raw = Buffer.from(JSON.stringify(envelope));
  event.rawBodyBase64 = raw.toString('base64');
  event.digest = sha(raw);
  replaced++;
}
assert.equal(replaced, fixtures.size);
const journal = events.map(row => JSON.stringify(row)).join('\n') + '\n';
writeFileSync(journalPath, journal);
writeFileSync(`${controls}/evidence/server-journal-sha256.txt`, `${sha(journal)}  journal.jsonl\n`);

const replay = spawnSync(process.execPath,
  ['--import', guard, '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', `${controls}/summarize.mjs`], { encoding: 'utf8' });
assert.equal(replay.status, 0, replay.error?.message ?? replay.stderr);
const original = JSON.parse(readFileSync(`${archive}/evidence/comparison.json`, 'utf8'));
const { rows } = JSON.parse(replay.stdout);
assert.equal(rows.length, original.rows.length);
for (const row of rows) {
  const baseline = original.rows.find(item => item.caseId === row.caseId);
  const fixture = fixtures.get(row.caseId);
  assert.deepEqual(row.before, baseline.before);
  assert.equal(row.after.complete, true);
  assert.deepEqual(row.after.checks, { ...baseline.after.checks, omitsUtensils: !fixture });
  assert.equal(row.after.contentPassed, !fixture);
  if (fixture) {
    assert.equal(row.after.centralMeal.analysis, fixture.analysis);
    console.log(`${row.caseId} ${fixture.utensil}: omitsUtensils=false, clientComplete=true`);
  }
  console.log(`${row.caseId} archived verdict: ${baseline.before.contentPassed} -> ${baseline.after.contentPassed}`);
}
JS

verify_evidence > "$scratch/after.log"
cmp "$scratch/before.log" "$scratch/after.log"
test -z "$(git status --porcelain --untracked-files=all)"
printf '%s\n' 'Archived images, provider responses and timing journals: SHA-256 unchanged'
