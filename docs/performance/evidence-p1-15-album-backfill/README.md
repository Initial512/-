# P1-15 相册补记关闭时的渲染

| 版本 | 完整 SHA | 证据 |
| --- | --- | --- |
| 集成前 master | `041cd464b4f836d00970e9e9f914ea91de621e9b` | [集成前复跑](runs/integration-baseline-041cd46.json) |
| 复核通过的原始提交 | `0f9518c9681bcdb836047f3ff2c9a5359c4ceafc` | [原始基线](runs/review-baseline-041cd46.json) · [原始候选](runs/review-candidate-0f9518c.json) |
| 独立合并提交 | `8beef967b87c0ed55aa44401e58da8f2a9852826` | [合入后复跑](runs/integration-master-8beef96.json) |

集成前后使用同一份仓库内渲染基准，在无源码改动的独立检出上各运行 3 轮，另有 1 轮预热。环境为 macOS 27.2.1 arm64、Node 24.22.1、React 19.3.0、React Native 0.88.1 和 Jest 30.5.2。原始复核 JSON 原样归档。[SHA-256 清单](SHA256SUMS)

## 渲染结果

计数为每轮 `DatePickerSheet` 的渲染次数。每组的提交次数与渲染次数一致。基准共用两处日期选择器的组件计数，因此首页日历用自己的组件计数和合并后综合计数交叉核对。

| 场景 | 基线日期选择器渲染 | 合入后日期选择器渲染 |
| --- | ---: | ---: |
| 首页网络切换 | 2 | 0 |
| 餐食详情页网络切换 | 2 | 0 |
| 食谱草稿输入 | 5 | 0 |
| 首页日历开关 | 4，其中首页日历 2、隐藏补记 2 | 2，均为首页日历 |

`AlbumBackfill` 包装组件仍随部分父级更新渲染，关闭状态下的日期选择器子树跳过这些更新。桌面 React 测量使用合成数据，真机帧率和实际触控耗时验收后置。

## 自动化回归

合入前候选与合入后干净检出均通过 5 套 UI、75 项测试，覆盖关闭态渲染、打开、未到餐次拦截、取消、重开、落库与识别入队。两端的 typecheck、lint 和 architecture audit 通过，集成差异的 `git diff --check` 通过。[合入后 UI 日志](runs/merged-ui.log) · [单独跟踪的告警重开测试](../p1-15-album-backfill-test-follow-up.md)

## 复跑

分别检出表中的集成前 master 和独立合并提交。在各自的 `health-ai-app` 目录安装锁定依赖或链接主仓已安装的 `node_modules`。每次执行下面的命令都会分配新输出目录。

```bash
OUT=$(mktemp -d /private/tmp/qingshi-p115-rerun.XXXXXX)
BENCH_LABEL="$(git rev-parse --short HEAD)" BENCH_ROUNDS=3 BENCH_OUT="$OUT/p1-15-hooks.json" \
  ./node_modules/.bin/jest \
  --config ../docs/performance/evidence-p1-15-p2-9-p2-10/jest.bench.config.cjs \
  --runInBand p1-15-hooks.bench.tsx
```

在合并提交对应的 `health-ai-app` 运行 UI 回归。

```bash
npm run test:ui -- --runTestsByPath \
  __tests__/ui/album-backfill-overlay.test.tsx \
  __tests__/ui/backfill-calendar.test.tsx \
  __tests__/ui/records-camera.test.tsx \
  __tests__/photo-submit-guards.test.tsx \
  __tests__/ui/meal-completion-app.test.tsx --silent
```
