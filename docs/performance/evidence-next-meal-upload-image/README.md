# 连拍上传图预处理验收

本地集成基线为 `2c73336d8ed9b29d5bd2c763f6e99ae85184c0e2`。来源分支为 `codex/next-meal-upload-image`，三个原始提交依次为：

| 提交 | 范围 |
| --- | --- |
| `9d30432b1f4735040999f98c9a9feca2ebd3433f` | 连拍中预备一张已落盘照片的上传 JPEG |
| `752265cc44ff5b54cc1b170ee0cf4304e6952eee` | 实际进入 HTTP 后才触发预处理，数据清除等待在途临时文件 |
| `10ae7e313b6db0f81863771026da0c378c03557a` | 发送前取消退款、原操作幂等重试、重启后清理残留 JPEG |

## K60 测量

真机用独立 Hermes 计时包，测试用户为 Android 用户 11，识图响应来自固定延时的隔离回环网关。有效对照共 8 轮、20 张。对照代码为 `6a897f80650247cdcc414c71aee67067ce3dc452` 和 `9d30432b1f4735040999f98c9a9feca2ebd3433f`。后两个修复提交的验收记录见下一节。

| 第 2 张快门到 POST 中位数 | 基线 | 候选 | 按原始时钟计算的缩短时间 |
| --- | ---: | ---: | ---: |
| 双张连拍 | 9,370.4 ms | 9,281.2 ms | 89.1 ms |
| 三张连拍 | 9,416.0 ms | 9,251.2 ms | 164.8 ms |

[逐张计时和完整中位数](k60/timing.md) · [原始对齐数据](k60/raw/joined.jsonl) · [发送顺序](k60/raw/send-order.jsonl) · [独立 APK 哈希](k60/raw/apk-sha256.txt)

从本目录复算发送顺序、样本数和计时表。脚本写入独立临时目录。

```sh
shasum -a 256 -c SHA256SUMS
work=$(mktemp -d)
cp -R k60/raw "$work/raw"
python3 -B k60/summarize.py "$work/raw" \
  baseline-2-r4 baseline-2-r5 candidate-2-r7 candidate-2-r8 \
  baseline-3-r4 baseline-3-r5 candidate-3-r6 candidate-3-r7 > "$work/timing-table.md"
cmp k60/raw/joined.jsonl "$work/raw/joined.jsonl"
cmp k60/raw/send-order.jsonl "$work/raw/send-order.jsonl"
sed '/^## 单张提前准备时序/,$d' k60/timing.md | grep -E '^\| |^## 对照中位数' > "$work/archived-rows.md"
grep -E '^\| |^## 对照中位数' "$work/timing-table.md" > "$work/actual-rows.md"
cmp "$work/archived-rows.md" "$work/actual-rows.md"
```

## 候选回归

验收使用 Node v24.22.1、真实文件 SQLite、实际 JPEG 读写和可控 HTTP 网关。两种 Node 模式为默认异步上下文和 `QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1`。

| 阶段 | 普通 Node | 禁用 Node 异步上下文 | 定向 UI |
| --- | ---: | ---: | ---: |
| HTTP 与清除边界修复 | 989 通过 | 989 通过 | 51 通过 |
| 发送前取消与重启恢复 | 993 通过 | 993 通过 | 60 通过 |

[HTTP 与清除边界负控](boundaries/before.node.txt) · [候选正控](boundaries/after.node.txt) · [双模式全量统计](boundaries/full-test-totals.txt) · [取消和重启负控](recovery/before.node.txt) · [最终候选正控](recovery/after.node.txt) · [双模式全量统计](recovery/full-test-totals.txt) · [四套 UI](recovery/targeted-ui.txt) · [Android PhotoTemp JVM 33 项结果](recovery/native-jvm-summary.txt)

从干净检出的 `health-ai-app` 目录执行：

```sh
env -u QINGSHI_DISABLE_NODE_ASYNC_CONTEXT npm test
QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=1 npm test
for mode in 0 1; do
  QINGSHI_DISABLE_NODE_ASYNC_CONTEXT=$mode npm run test:ui -- --runTestsByPath \
    __tests__/ui/photo-tree-adapter.test.tsx __tests__/ui/photo-processing.test.tsx \
    __tests__/ui/recognition-ui-to-queue.test.tsx __tests__/ui/records-camera.test.tsx --silent
done
```

## 本地原件

主仓的 `health-ai-app/artifacts/archive-next-meal-upload-10ae7e3/` 单独保存三份原始归档、两份计时 APK、采集脚本和完整测试日志。原件的三个 `SHA256SUMS` 共覆盖 94 个文件。Git 内保留可复算的 K60 原始计时数据、计时 APK 哈希和去除本机路径的回归摘录。
