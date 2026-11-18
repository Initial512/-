#!/usr/bin/env bash
# Stage an independent Android acceptance package. Never install over the user's app.
set -euo pipefail
source_dir="$(cd "$(dirname "$0")/../.." && pwd)"
test_dir="$(mktemp -d "${TMPDIR:-/tmp}/qingshi-m2b-device.XXXXXX")"
rsync -a --exclude /node_modules --exclude /android --exclude /ios --exclude /.expo --exclude /.git "$source_dir/" "$test_dir/"
# Root-only exclusions retain modules/*/android (required native config and photo module).
ln -s "$source_dir/node_modules" "$test_dir/node_modules"
mv "$test_dir/app.config.cjs" "$test_dir/app.config.original.cjs"
cat > "$test_dir/app.config.cjs" <<'CONFIG'
const base = require('./app.config.original.cjs');
module.exports = input => { const c = base(input); return {
  ...c, name: '轻食记·账号隔离测试', android: {
    ...c.android, package: 'com.aihealth.mvp.accounttest2', allowBackup: false,
  },
}; };
CONFIG
node - "$test_dir/package.json" <<'JS'
const fs = require('node:fs'); const path = process.argv[2];
const p = JSON.parse(fs.readFileSync(path));
p.expo = { ...p.expo, autolinking: { ...p.expo?.autolinking, nativeModulesDir: './modules' } };
fs.writeFileSync(path, JSON.stringify(p, null, 2) + '\n');
JS
printf 'Staged isolated project: %s\n' "$test_dir"
printf '%s\n' 'Build/install/Metro and force-stop commands: see docs/backend-migration/M2-B-report.md.'
