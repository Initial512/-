#!/bin/sh
# 用本机 Chrome 无头模式把 index.html 渲染成 PNG。只读本地文件，不联网。
# 用法：sh render.sh            （全部）
#       sh render.sh home       （单屏）
# 说明：在受限 shell 里 Chrome 自己的沙箱起不来，所以加 --no-sandbox；只用于渲染本目录的静态稿。
set -eu
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PROFILE="${KIROCREW_SCRATCH:-${TMPDIR:-/tmp}}/moonlight-render-profile"
OUT="renders"
mkdir -p "$OUT" "$PROFILE"
URL="file://$(pwd)/index.html"

shot() { # $1=输出名 $2=宽 $3=高 $4=倍率 $5=查询串
  perl -e 'alarm 90; exec @ARGV' "$CHROME" --headless=new --no-sandbox --disable-gpu --hide-scrollbars \
    --no-first-run --no-default-browser-check --disable-extensions --user-data-dir="$PROFILE" \
    --force-device-scale-factor="$4" --window-size="$2,$3" --virtual-time-budget=4000 \
    --screenshot="$OUT/$1.png" "$URL?$5" 2>&1 | grep -o "[0-9]* bytes written" | sed "s/^/$1: /" || echo "失败：$1"
}

SCREENS="home detail records home-nokey detail-nokey detail-unreliable detail-expanded"
if [ $# -gt 0 ]; then SCREENS="$*"; fi
for s in $SCREENS; do shot "$s" 390 844 2 "only=$s"; done
if [ $# -eq 0 ]; then
  shot board-main 1346 1250 1.5 "board=main"
  shot board-states 1776 1170 1.5 "board=states"
fi
