#!/bin/sh
# 用本机 Chrome 无头模式把稿件渲染成 PNG。只读本地文件，不联网。
# 用法：sh render.sh           （全部：已确认三页 + 第一、二、三批）
#       sh render.sh index     （只渲染已确认的三页和关键状态）
#       sh render.sh batch-1   （只渲染第一批）
#       sh render.sh batch-2   （只渲染第二批）
#       sh render.sh batch-3   （只渲染第三批）
# 说明：在受限 shell 里 Chrome 自己的沙箱起不来，所以加 --no-sandbox；只用于渲染本目录的静态稿。
# 第一批、第二批的 PNG 不进 Git（见同目录 .gitignore），需要时用本脚本重新生成。
set -eu
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PROFILE="${KIROCREW_SCRATCH:-${TMPDIR:-/tmp}}/moonlight-render-profile"
OUT="renders"
mkdir -p "$OUT" "$PROFILE"

shot() { # $1=页面文件 $2=输出名 $3=宽 $4=高 $5=倍率 $6=查询串
  perl -e 'alarm 90; exec @ARGV' "$CHROME" --headless=new --no-sandbox --disable-gpu --hide-scrollbars \
    --no-first-run --no-default-browser-check --disable-extensions --user-data-dir="$PROFILE" \
    --force-device-scale-factor="$5" --window-size="$3,$4" --virtual-time-budget=4000 \
    --screenshot="$OUT/$2.png" "file://$(pwd)/$1?$6" 2>&1 | grep -o "[0-9]* bytes written" | sed "s/^/$2: /" || echo "失败：$2"
}

render_index() {
  for s in home detail records home-nokey detail-nokey detail-unreliable detail-expanded; do shot index.html "$s" 390 844 2 "only=$s"; done
  shot index.html board-main 1346 1250 1.5 "board=main"
  shot index.html board-states 1776 1170 1.5 "board=states"
}

render_batch1() {
  for s in w1 w2 w3 m1 m2 m3 m5 w2-bottom m2-confirm m2-ready m3-review m2-unverified; do shot batch-1.html "b1-$s" 390 844 2 "only=$s"; done
  shot batch-1.html b1-board-onboarding 1346 1250 1.5 "board=onboarding"
  shot batch-1.html b1-board-mine 1776 1250 1.5 "board=mine"
  shot batch-1.html b1-board-states 2206 1250 1.5 "board=states"
}

render_batch2() {
  for s in m4 m6 m7 h2 c2 r2 r4 h2-estimated c2-nokey c2-perm r4-notime m7-typed; do shot batch-2.html "b2-$s" 390 844 2 "only=$s"; done
  shot batch-2.html b2-board-mine 1346 1250 1.5 "board=mine"
  shot batch-2.html b2-board-flow 1776 1250 1.5 "board=flow"
  shot batch-2.html b2-board-states 2206 1250 1.5 "board=states"
}

render_batch3() {
  for s in d3 d5 d6 d7 d8 d4 d1-duplicate d5-moved d8-processing d7-missing d5-import d6-samefile; do shot batch-3.html "b3-$s" 390 844 2 "only=$s"; done
  shot batch-3.html b3-board-main 1346 1250 1.5 "board=main"
  shot batch-3.html b3-board-more 1346 1250 1.5 "board=more"
  shot batch-3.html b3-board-states 1776 1250 1.5 "board=states"
  shot batch-3.html b3-board-states2 956 1250 1.5 "board=states2"
}

render_batch4() {
  for s in t1 t2 t3 t4 t5 t5-stale t1-empty t2-edit t3-empty t4-off; do shot batch-4.html "b4-$s" 390 844 2 "only=$s"; done
  shot batch-4.html b4-board-main 1346 1250 1.5 "board=main"
  shot batch-4.html b4-board-more 1346 1250 1.5 "board=more"
  shot batch-4.html b4-board-states 1776 1250 1.5 "board=states"
}

case "${1:-all}" in
  all) render_index; render_batch1; render_batch2; render_batch3; render_batch4 ;;
  index) render_index ;;
  batch-1) render_batch1 ;;
  batch-2) render_batch2 ;;
  batch-3) render_batch3 ;;
  batch-4) render_batch4 ;;
  *) echo "用法：sh render.sh [all|index|batch-1|batch-2|batch-3|batch-4]"; exit 1 ;;
esac
