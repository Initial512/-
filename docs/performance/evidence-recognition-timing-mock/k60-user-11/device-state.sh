#!/usr/bin/env bash
set -euo pipefail
serial=${1:?K60 USB serial}
adb -s "$serial" shell '
echo "current_user=$(am get-current-user)"
for user in 0 11 12 999; do
  echo "package_paths_user=$user"
  pm path --user "$user" com.aihealth.mvp
  pm path --user "$user" com.aihealth.mvp.framediag
done
for pkg in com.aihealth.mvp com.aihealth.mvp.framediag; do
  echo "package=$pkg"
  dumpsys package "$pkg" | grep -E "versionCode=|versionName=|lastUpdateTime="
done
for config in 0:com.aihealth.mvp 11:com.aihealth.mvp 11:com.aihealth.mvp.framediag; do
  user=${config%%:*}; package=${config#*:}
  echo "apk_sha256_for_user=$user package=$package"
  for path in $(pm path --user "$user" "$package" | sed "s/^package://"); do sha256sum "$path"; done
done
dumpsys activity activities | grep "topResumedActivity" | tail -1
'
