#!/usr/bin/env bash
# Build an isolated Hermes release probe with real hosted HTTPS, SQL/startup marks and AI fetch timings.
# Never install this package over com.aihealth.mvp; its applicationId is com.aihealth.mvp.acceptance.
set -euo pipefail
repo="${1:?usage: build_network_probe.sh <repo> <full-source-sha> <output-apk>}"
sha="${2:?full source SHA required}"
out="${3:?output APK required}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo 'full SHA required'; exit 2; }
[[ "$out" = /* ]] || { echo 'absolute output path required'; exit 2; }
tools="$(cd "$(dirname "$0")" && pwd)"
stage="${TMPDIR:-/tmp}/acceptance-android-hermes-network-probe"
[ ! -e "$stage" ] || { echo "staging already exists: $stage"; exit 2; }
mkdir -p "$stage"
archive="${TMPDIR:-/tmp}/acceptance-android-hermes-network-source.tar"
git -C "$repo" archive -o "$archive" "$sha"
tar -xf "$archive" -C "$stage"
rm -f "$archive"
ln -s "$repo/health-ai-app/node_modules" "$stage/health-ai-app/node_modules"
mv "$stage/health-ai-app/app.config.cjs" "$stage/health-ai-app/app.config.original.cjs"
cat > "$stage/health-ai-app/app.config.cjs" <<'CONFIG'
const base = require('./app.config.original.cjs');
module.exports = input => { const config = base(input); return {
  ...config,
  name: '轻食记·Hermes验收探针',
  updates: { ...config.updates, enabled: false },
  android: { ...config.android, package: 'com.aihealth.mvp.acceptance', allowBackup: false },
}; };
CONFIG
node "$tools/apply_acceptance_probe.mjs" "$stage/health-ai-app"
export APP_VARIANT=hosted-internal
export EXPO_PUBLIC_HOSTED_INTERNAL=true
export EXPO_PUBLIC_ACCOUNT_API_URL=https://47.76.54.27
export EXPO_PUBLIC_ACCOUNT_DEV=false
export EXPO_PUBLIC_INTERNAL_BUILD=false
export EXPO_PUBLIC_PHOTO_TEMP_PROTOTYPE=false
(
  cd "$stage/health-ai-app"
  npx --no-install expo prebuild --platform android --no-install
)
python3 - "$stage/health-ai-app/android/app/build.gradle" <<'PY'
from pathlib import Path
import sys
path = Path(sys.argv[1])
text = path.read_text()
old = 'release {\n'
assert text.count(old) == 1
path.write_text(text.replace(old, old + '            debuggable true\n'))
PY
(
  cd "$stage/health-ai-app/android"
  ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain
)
cp "$stage/health-ai-app/android/app/build/outputs/apk/release/app-release.apk" "$out"
python3 - "$out" <<'PY'
import hashlib, json, sys, zipfile
path = sys.argv[1]
with zipfile.ZipFile(path) as archive:
    bundle = archive.read('assets/index.android.bundle')
    assert bundle[:8].hex() == 'c61fbc03c103191f'
    assert 'lib/arm64-v8a/libhermesvm.so' in archive.namelist()
print(json.dumps({'apkSha256': hashlib.sha256(open(path, 'rb').read()).hexdigest(),
                  'bundleSha256': hashlib.sha256(bundle).hexdigest(), 'hermesBytecode': True}))
PY
