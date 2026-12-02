# P1-15 相册补记告警关闭重开验收

| 版本 | 完整 SHA |
| --- | --- |
| 基线 | `36d01024557434654e94f769a81913b6a5a5429c` |
| 测试候选 | `910a448ef5f50a48b2790f198bb26526074710ff` |

在独立分支 `codex/test-p1-15-backfill-alert-reopen` 上验收。候选只修改 `album-backfill-overlay.test.tsx`，证据另行提交。运行环境为 macOS 27.2.1 arm64、Node 24.22.1、npm 11.19.1、Jest 30.5.2、React 19.3.0 和 React Native 0.88.1。工作树使用从相同 `package-lock.json` 的检出复制的已安装依赖。

## 新增断言

1. 经饮食页 `RecordsScreen` 的「从相册补记」按钮打开真实 `usePhotoCapture` 和补记弹层。测试时钟固定为 2026-11-04 10:00（UTC+8），相册选择器返回合成照片。选中晚餐后确认 11 月 4 日补记。
2. 直接点击弹层标题栏的关闭按钮前，断言告警可见，且文案为「这一餐的时间 18:30 还没到，暂时不能补记」。从确认到关闭之间没有点击日期、餐次或「回到今天」。
3. 等待关闭动画结束，再点「从相册补记」。断言系统选择器累计调用两次，重开后旧告警消失，11 月 4 日「今天」和默认午餐均为选中状态。
4. 在关闭前、关闭完成后和重开后分别检查测试 SQLite 中 `meals`、`meal_photos`、`ai_jobs` 均为零行，队列入口 `runQueue` 累计调用零次。原有用例仍覆盖切换到历史日期后取消、重开恢复当天，以及确认历史晚餐后落库和按任务 ID 启动队列。

## 相关 UI 回归

| 运行 | 测试套件 | 通过 | 失败 | 跳过 | 日志 |
| --- | ---: | ---: | ---: | ---: | --- |
| 基线 UI | 7 | 105 | 0 | 0 | [baseline-ui.log](runs/baseline-ui.log) |
| 候选 UI | 7 | 106 | 0 | 0 | [candidate-ui.log](runs/candidate-ui.log) |
| 候选只跑新增用例 | 1 | 1 | 0 | 2 | [focused-ui.log](runs/focused-ui.log) |
| 临时副本模拟旧告警残留 | 1 | 0 | 1（预期） | 2 | [alert-reset-mutation.log](runs/alert-reset-mutation.log) |

候选 7 套 UI 覆盖相册补记弹层 3 项、补记日历 12 项、日历着色 9 项、记录拍照 20 项、照片提交守卫 23 项、餐食完成 18 项、识别入队 21 项。聚焦运行用名称过滤跳过同文件的关闭态渲染和历史补记整链路用例，两项在候选 UI 复跑中均通过。

临时副本仅移除 `DatePickerSheet` 重开分支的 `setBackfillError(null)`。新增用例在「重开后无告警」断言处复现晚餐告警残留，Jest 退出码为 1。候选 UI 无失败。

## 差异检查

`git diff --check` 和基线到候选的 `git diff --check` 均通过。候选差异只包含相册补记回归测试文件。[diff-check.log](runs/diff-check.log)

## 静态检查

候选的应用 TypeScript 类型检查和变更测试文件的 ESLint 均通过。[static-checks.log](runs/static-checks.log)

## 实跑命令

在基线和候选各自的 `health-ai-app` 目录运行下列 UI 命令。基线使用第一条，候选使用第二条并记录每个用例的结果。

```bash
ui_paths=(
  __tests__/ui/album-backfill-overlay.test.tsx
  __tests__/ui/backfill-calendar.test.tsx
  __tests__/ui/calendar-coloring.test.tsx
  __tests__/ui/records-camera.test.tsx
  __tests__/photo-submit-guards.test.tsx
  __tests__/ui/meal-completion-app.test.tsx
  __tests__/ui/recognition-ui-to-queue.test.tsx
)
npm run test:ui -- --runTestsByPath "${ui_paths[@]}" --silent --verbose
npm run test:ui -- --runTestsByPath "${ui_paths[@]}" --silent --verbose --reporters=default
```

在候选 `health-ai-app` 运行聚焦用例及静态检查。对照运行从仓库根目录用 `git archive "$candidate" | tar -x -C "$scratch"` 准备临时副本，链接相同依赖，按对照日志中的 diff 修改副本后，在副本的 `health-ai-app` 执行同一聚焦命令。

```bash
npm run test:ui -- --runTestsByPath __tests__/ui/album-backfill-overlay.test.tsx \
  --testNamePattern='clears a visible unreached-meal alert' --silent --verbose --reporters=default
npm run typecheck
./node_modules/.bin/eslint __tests__/ui/album-backfill-overlay.test.tsx
```

在独立工作树根目录运行差异检查。

```bash
baseline=36d01024557434654e94f769a81913b6a5a5429c
candidate=910a448ef5f50a48b2790f198bb26526074710ff
git diff --check
git diff --check "$baseline..$candidate"
git diff --name-status "$baseline..$candidate"
```
