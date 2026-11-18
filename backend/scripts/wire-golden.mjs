// Wire-level golden: the exact bytes the transport would send vs the unchanged client builders.
// Offline only. `--write` records client digests after an approved contract change.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildVisionRequestBody } from '../../health-ai-app/src/infrastructure/deepseek/visionRequest.ts';
import { buildRecipeRequestBody } from '../../health-ai-app/src/infrastructure/deepseek/recipeRequest.ts';

const file = new URL('../contracts/wire-golden.json', import.meta.url);
const golden = JSON.parse(fs.readFileSync(file, 'utf8'));
const sha = s => crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
const client = (c, jsonMode = false) => c.kind === 'recognition'
  ? buildVisionRequestBody({ base64Jpeg: c.payload.image.base64, userDescription: c.payload.user_description, jsonMode })
  : buildRecipeRequestBody(c.payload.history, c.payload.question);

const py = spawnSync(fileURLToPath(new URL('../.venv/bin/python', import.meta.url)), ['-c', `
import json, sys
from app.gateway_provider import build_request
from app.deepseek_provider import prepare_body, encode_body
cases, json_true = json.load(sys.stdin)
wire = [encode_body(prepare_body(c["kind"], build_request(c["kind"], c["payload"]))).decode() for c in cases]
rejected = []
for body in json_true:
    try:
        prepare_body("recognition", body)
        rejected.append(False)
    except ValueError:
        rejected.append(True)
print(json.dumps([wire, rejected]))
`], { cwd: new URL('../', import.meta.url), encoding: 'utf8',
  input: JSON.stringify([golden.cases, golden.cases.filter(c => c.kind === 'recognition').map(c => client(c, true))]) });
assert.equal(py.status, 0, py.stderr);
const [wire, rejected] = JSON.parse(py.stdout);

let n = 0;
golden.cases.forEach((c, i) => {
  const bytes = JSON.stringify(client(c));
  assert.equal(wire[i], bytes, `server wire bytes == client bytes, case ${i}`);
  if (process.argv.includes('--write')) c.sha256 = sha(bytes);
  assert.equal(sha(bytes), c.sha256, `client digest unchanged, case ${i}`);
  assert.equal(c.kind === 'recognition', !('response_format' in JSON.parse(bytes)), `json mode, case ${i}`);
  n += 3;
});
golden.cases.filter(c => c.kind === 'recognition').forEach((c, i) => {
  // Client diagnostics-only jsonMode=true differs ONLY by response_format and is not a server path.
  const { response_format, ...rest } = client(c, true);
  assert.deepEqual(response_format, { type: 'json_object' });
  assert.deepEqual(rest, client(c));
  assert.equal(rejected[i], true, `server refuses vision response_format, case ${i}`);
  n += 3;
});
if (process.argv.includes('--write')) fs.writeFileSync(file, JSON.stringify(golden, null, 1) + '\n');
console.log(`${n} wire-level golden assertions passed (${golden.cases.length} cases, model deepseek-flash, vision jsonMode=false)`);
