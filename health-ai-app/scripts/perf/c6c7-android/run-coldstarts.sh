#!/usr/bin/env bash
# 第七批 C6/C7：在 Android 真机上对独立 perf 包做冷启动采样（仅 com.aihealth.mvp.perftest）。
# 用法：run-coldstarts.sh <输出目录> <场景名> <次数> [数据 tar | fresh | keep]
#   数据 tar：先强停、清空该包 files/SQLite 与 files/photos，再解包合成数据（之后每次冷启动不再恢复，测稳态）。
#   fresh：每次冷启动前 pm clear（只清这个 perf 包），测首次安装路径。
#   keep：沿用当前数据。
set -euo pipefail
export ADB_LIBUSB=0
PKG=com.aihealth.mvp.perftest
SERIAL=${SERIAL:-9bf4704}
adb_() { adb -s "$SERIAL" "$@"; }
out="$1"; scenario="$2"; runs="$3"; data="${4:-keep}"
[ "$PKG" = com.aihealth.mvp.perftest ] || exit 1
mkdir -p "$out"
restore() {
  adb_ shell am force-stop "$PKG"
  # 只替换合成账号的数据集。保留该 perf 包的合成账号登录与 registry；其余包完全不碰。
  adb_ shell "run-as $PKG sh -c 'rm -rf files/perf-seed files/datasets/perf-dataset-0001; rm -f files/SQLite/dataset_perf-dataset-0001.sqlite files/SQLite/dataset_perf-dataset-0001.sqlite-wal files/SQLite/dataset_perf-dataset-0001.sqlite-shm; mkdir -p files/perf-seed files/datasets/perf-dataset-0001'"
  adb_ push "$1" /data/local/tmp/qsj7-synthetic-seed.tar >/dev/null
  adb_ shell chmod 644 /data/local/tmp/qsj7-synthetic-seed.tar
  adb_ shell "run-as $PKG sh -c 'cd files/perf-seed && tar -xf /data/local/tmp/qsj7-synthetic-seed.tar'"
  adb_ shell rm -f /data/local/tmp/qsj7-synthetic-seed.tar
  adb_ shell "run-as $PKG sh -c 'mv files/perf-seed/SQLite/health_data.sqlite files/SQLite/dataset_perf-dataset-0001.sqlite; mv files/perf-seed/photos files/datasets/perf-dataset-0001/photos; rm -rf files/perf-seed; find files/datasets/perf-dataset-0001/photos -type f | wc -l'"
}
if [ "$data" != keep ] && [ "$data" != fresh ]; then restore "$data"; fi
[[ "$scenario" =~ ^[a-zA-Z0-9_-]+$ ]] || exit 2
for i in $(seq 1 "$runs"); do
  if [ "$data" = fresh ]; then adb_ shell pm clear "$PKG" >/dev/null; fi
  adb_ shell am force-stop "$PKG"
  # 保持亮屏；仅在无密码锁屏（secure=false）时上滑解锁，有密码锁屏则停止。
  adb_ shell input keyevent KEYCODE_WAKEUP
  if adb_ shell dumpsys window policy | grep -q 'showing=true'; then
    adb_ shell dumpsys window policy | grep -q 'secure=false' || { echo 'keyguard is secure; stop'; exit 2; }
    adb_ shell input swipe 720 2400 720 800 300; sleep 1
  fi
  adb_ logcat -c
  sleep 1
  launch=$(adb_ shell "echo T0 \$(date +%s%3N); am start -W -n $PKG/.MainActivity")
  file="$out/$scenario-$(printf %02d "$i").log"
  printf '%s\n' "$launch" > "$file"
  ok=0
  for _ in $(seq 1 80); do
    sleep 0.5
    lines=$(adb_ logcat -d -v epoch -s ReactNativeJS:I | grep 'QSJ_PERF' || true)
    if [ -n "$lines" ]; then
      total=$(printf '%s\n' "$lines" | head -1 | sed -E 's/.*QSJ_PERF [a-z0-9]+ [0-9]+\/([0-9]+) .*/\1/')
      have=$(printf '%s\n' "$lines" | wc -l | tr -d ' ')
      if [ "$have" -ge "$total" ]; then ok=1; break; fi
    fi
  done
  printf '%s\n' "$lines" >> "$file"
  echo "$scenario run $i ok=$ok"
done
adb_ shell am force-stop "$PKG"
