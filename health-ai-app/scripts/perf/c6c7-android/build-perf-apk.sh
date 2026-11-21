#!/usr/bin/env bash
# 第七批 C6/C7：构建独立 perf 测试包 com.aihealth.mvp.perftest（本地 Gradle，不用 EAS 云端）。
# 用法：build-perf-apk.sh <源码 health-ai-app 目录> <标签> [覆盖文件 tar]
# 只在临时目录中改包名并注入探针；不改动源码目录，不生成正式包的原生工程。
set -euo pipefail
source_dir="$(cd "$1" && pwd)"; label="$2"; overlay="${3:-}"
[[ "$label" =~ ^[a-zA-Z0-9_-]+$ ]] || { echo 'invalid staging label'; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
stage="${TMPDIR:-/tmp}/qsj7-perf-$label"
[ ! -e "$stage" ] || { echo "staging already exists: $stage"; exit 2; }
mkdir -p "$stage"
rsync -a --exclude /node_modules --exclude /android --exclude /ios --exclude /.expo --exclude /.git --exclude /artifacts \
  --exclude '/modules/*/android/build' "$source_dir/" "$stage/"
[ -n "$overlay" ] && tar -xf "$overlay" -C "$stage"
ln -s "$source_dir/node_modules" "$stage/node_modules"
mv "$stage/app.config.cjs" "$stage/app.config.original.cjs"
cat > "$stage/app.config.cjs" <<'CONFIG'
const base = require('./app.config.original.cjs');
module.exports = input => { const c = base(input); return {
  ...c, name: '轻食记·性能测试', updates: { ...c.updates, enabled: false },
  android: { ...c.android, package: 'com.aihealth.mvp.perftest', allowBackup: false },
}; };
CONFIG
node - "$stage/package.json" <<'JS'
const fs = require('node:fs'); const path = process.argv[2];
const p = JSON.parse(fs.readFileSync(path));
p.expo = { ...p.expo, autolinking: { ...p.expo?.autolinking, nativeModulesDir: './modules' } };
fs.writeFileSync(path, JSON.stringify(p, null, 2) + '\n');
JS
node "$here/apply-probe.mjs" "$stage"
cd "$stage"
APP_VARIANT=hosted-internal EXPO_PUBLIC_HOSTED_INTERNAL=true EXPO_PUBLIC_ACCOUNT_API_URL=https://offline.invalid EXPO_PUBLIC_INTERNAL_BUILD=false npx --no-install expo prebuild --platform android --no-install >/dev/null
# release 构建（JS 打包进 APK、Hermes 字节码）；debuggable 仅为 run-as 推送合成数据，前后两版一致。
perl -0pi -e 's/(release \{\n)/$1            debuggable true\n/' android/app/build.gradle
grep -q 'debuggable true' android/app/build.gradle
cd android
APP_VARIANT=hosted-internal EXPO_PUBLIC_HOSTED_INTERNAL=true EXPO_PUBLIC_ACCOUNT_API_URL=https://offline.invalid EXPO_PUBLIC_INTERNAL_BUILD=false ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain -q
apk="$stage/android/app/build/outputs/apk/release/app-release.apk"
out="$(dirname "$stage")/qsj7-perftest-$label.apk"
cp "$apk" "$out"
shasum -a 256 "$out"
