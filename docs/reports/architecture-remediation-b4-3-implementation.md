# B4-3 实施报告：usePhotoCapture Persistence 依赖收敛

- **日期**：2026-11-06
- **基线**：`master` / `6081d09eb207395d0d267bf49dec8aa3c61523ec`
- **提交标题**：`refactor(architecture): isolate photo capture persistence access`
- **范围**：仅将 `usePhotoCapture` 的餐食读取、餐次写入和重拍删除条件查询迁入现有 Application 用例；未改数据库、事务、照片规则或队列实现。

## 1. 基线与工作区保护

- `master` 和 HEAD 均符合预期，`6081d09` 属于当前提交历史。
- Git 根目录是仓库顶层；npm package 位于 `health-ai-app/`。从 package 目录执行的基线 `npm run verify` 成功。
- 基线：Node 472、Jest 279、Skip 0；TypeScript 通过；密钥扫描通过。
- ESLint 有 0 error、1 条既有 warning：`__tests__/ui/records-injection.test.tsx:2` 的 `screen` 未使用。
- 所有执行前已有的未跟踪文件均保留，未暂存或纳入本轮提交。

## 2. 变更文件

| 文件 | 变更 |
| --- | --- |
| `health-ai-app/src/app/usePhotoCapture.ts` | 移除 Persistence import；通过 `createMealEditing` 读取重拍记录、设置餐次和查询能否删除旧记录。 |
| `health-ai-app/src/application/mealEditing.ts` | 扩展既有用例，增加 `readRecord` 与 `canDiscardForRetake`，并复用 `readRecord` 实现既有 `readRecordView`。 |
| `health-ai-app/__tests__/meal-editing.test.tsx` | 新增 3 个真实 SQLite 测试：重拍读取与缺失记录、删除条件查询、读取错误传播。 |
| `docs/reports/architecture-remediation-b4-3-implementation.md` | 本实施报告。 |

没有新增 Repository Port、Factory、Adapter 或新用例；没有修改 Schema、SQL、事务、`jobRunner`、Key、网络请求或 MealRoute。

## 3. 调用链

```text
usePhotoCapture
  └─ useMemo(createMealEditing({ db, now, tzOffsetMin }))
       ├─ retake 展示读取 / 保存时读取
       │    └─ editing.readRecord(mealId)
       │         └─ findMealRecord(db, mealId)
       ├─ 沿用旧餐次
       │    └─ editing.updateType({ mealId, slot })
       │         └─ setMealType(db, mealId, slot, now())
       └─ 判断旧记录是否可软删除
            └─ editing.canDiscardForRetake(mealId)
                 └─ canDiscardForRetake(db, mealId)
```

新记录仍由原有 `submitPhoto` 保存；条件满足后仍由原有 `deleteMeal` 软删除旧记录。Application 方法只是将已存在的查询/更新能力归入现有用例，没有复制业务规则。

## 4. 生命周期和业务语义复核

Hook 的异步编排与边界未重写。diff 仅替换 Persistence 调用点及其所属依赖；以下逻辑保持原样：

- `generation` 与 `isLive` 检查、`submissionLock` / `pickerLock`。
- 照片会话、capture → acceptPhoto → save 顺序、相册迟到回调的会话校验。
- 保存中卸载后的本地持久化行为、清理与错误处理。
- 重拍先读取旧记录，再按原日期/时间和可选餐次保存新记录；设置餐次失败时保留旧记录；旧记录仅在原条件成立时软删除。
- 自动追加授权、授权成功后的刷新 / `bumpDetailEpoch` / `runQueue` 调度时机。

记录不存在仍返回 `null`、不应用重拍日期/餐次；`canDiscardForRetake` 对不存在记录返回 `false`。读取错误沿原 Promise 传播，由 Hook 既有 catch 分支处理；预览标签读取仍吞掉错误。

## 5. 架构验收

- `usePhotoCapture.ts` 不再 import `infrastructure/persistence`，也不再直接调用 Repository 函数。
- Application 未发现 React、React Native 或 Expo import。
- Infrastructure 到 Application 的搜索只发现 `nativeConfig.ts` 对 `recoveryCoordinator.ts` 的 `import type`，没有运行时反向依赖；无 Application / Persistence 运行时循环。
- 没有新增空壳包装：新增方法均直接承接对应 Repository 查询，`updateType` 复用原有更新规则。

## 6. 测试和验证

完整运行 `cd health-ai-app && npm run verify`：

| 检查 | 结果 |
| --- | --- |
| TypeScript | 通过 |
| ESLint | 0 error；同基线 1 条未使用 `screen` warning |
| Node | 472 passed / 0 failed / 0 skipped |
| Jest | 31 suites；282 passed / 0 failed（基线 279，本轮新增 3） |
| 密钥扫描 | 扫描 653 个文件，未发现疑似真实 DeepSeek Key |
| `git diff --check` | 通过 |
| `npm run verify` | exit 0 |

现有 UI 覆盖继续通过，包括正常拍照保存、餐次和历史日期沿用、旧记录不可删除时保留、相册迟到回调 / 关闭后旧相机回调防护、重复捕获与重复识别锁、保存中卸载、自动追加授权和队列调度。完整套件没有删除或弱化既有断言。

## 7. 回滚

```bash
git revert <B4-3 提交 SHA>
```

本轮无 Schema 或数据格式变更；回滚该提交即可恢复 Hook 的原有 Persistence 调用及对应 Application / 测试扩展。
