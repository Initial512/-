# 首次同步事务与清单验收

## 基线

2026-11-30 从本地 `master` 的 `c3805e9f08f067c2da2ede0fbd41a340c9820c0a` 创建 `codex/initial-sync-batching` 独立工作树。基线 SQLite 迁移为 v18，包含 `18fed7b` 的事务和作用域接口。开工前的 SQLite、云同步和首页定向回归通过 106 项，typecheck、lint 和架构审计通过。

基线在一个 `BEGIN IMMEDIATE` 中登记旧记录、修复操作 ID、序列化待同步记录，并把完整 outbox 内容复制进 `sync_state`。事务提交后才请求云端 bootstrap。

## 改动与回归

| 编号 | 改动 | 实际回归 |
| --- | --- | --- |
| P1-14 | v19 追加迁移，以 NULL 安全比较替换餐食、照片、食物的 UPDATE 触发器。时间戳仍随实质变更序列化，单独刷新 `updated_at` 或本机照片路径时保留 outbox。餐食删除生成墓碑，照片和食物的协议状态变化仍登记。 | 新库和 v18 带待同步行的旧库通过。比较了完整的 pending 和 isolated 行，验证 NULL 双向变化、照片状态、餐食删除、子项删除和远端应用无回声。 |
| P2-3 | v20 的紧凑清单保留发布状态，payload 保存在 outbox。对 pending 集合或同步内容的提交会同步标记该清单已变化。历史数组仍按原内容验证及续传，随既有同步流程清除。操作 ID 修复走仅含待修复行的索引，登记新记录时直接分配 UUID。 | v19 历史清单升级后保留快照 ID、offset、操作 ID 和 payload。紧凑清单通过重启、payload 变化和事务回滚测试。修复查询命中部分索引，已有 UUID、内容及重试状态保持一致。 |
| P1-11 | v21 按主键分批登记，每批最多 100 个实体，登记和游标同事务提交。随后分批修复 ID 和序列化，最后一个事务确认待处理队列为空后发布。清除和代次重置会清理登记游标。 | 信号控制测试确认首页查询在首批提交后、发布前完成。登记中断重启从原主键续跑，序列化中断回滚当前批，并发恢复与重复运行保留已有操作 ID。覆盖批次间提交且主键排在游标之前的新增、已序列化记录的编辑和删除、首轮云快照期间的本地变更，以及代次清理后零 bootstrap 请求。 |

冻结点是最后一个事务的提交。同步状态初始化前的历史记录由主键扫描登记，初始化后的本地新增、编辑和删除由现有触发器补入队列。已发布后发生的编辑走正常 outbox 序列化和推送。

## 同库性能比较

使用 Node 24.22.1 和 SQLite 3.53.4。每轮从同一个合成 v18 文件复制，两版各执行 7 轮。样本包含 2,400 餐、2,400 张照片、4,800 个食物和 1,200 条已有 outbox 操作，其中 10 条是待修复的旧式 ID。首页读取目标日期的 6 餐，首个写事务开始后立即发起读取。

| 指标 | 基线 v18 | 本分支 v21 |
| --- | ---: | ---: |
| 已发布清单体积 | 6,314,401 B | 13 B |
| 首次同步 ID 修复检查行数 | 3,600 | 10 |
| 首次同步 ID 修复修改行数 | 1,210 | 10 |
| 无积压时 ID 修复检查行数 | 2,400 | 0 |
| 首次同步写事务数 | 1 | 53 |
| 各轮最长写事务，中位 / 最大 | 120.94 / 180.46 ms | 8.19 / 20.88 ms |
| 首页等待，中位 / 最大 | 121.29 / 180.85 ms | 0.45 / 0.97 ms |
| 首页早于清单发布完成 | 0 / 7 | 7 / 7 |

修复检查行数按 SQLite 查询计划统计。旧版两次全表扫描分别读 1,200 和 2,400 行，新版首次同步扫描部分索引中的 10 个候选项。数据为桌面 SQLite 合成负载，真机验收后置。

复现命令与原始结果见 [benchmark.mjs](benchmark.mjs) 和 [benchmark-results.jsonl](benchmark-results.jsonl)。

```sh
node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  docs/performance/evidence-initial-sync-2026-11-30/benchmark.mjs <基线检出路径> <候选检出路径>
```

## 本分支验证

- Node 回归 894/894 通过，含 SQLite 事务、迁移、云同步、清除和首页数据。回环监听测试在允许监听本机的环境中通过。
- UI 回归 47 个套件、503/503 通过，含首页快照、前后台切换和云同步设置。
- typecheck、lint、架构审计和 `git diff --check` 通过。
- `sqlDatabase.ts` 与基线无差异。

## 第二批合入后的复跑

- `cloud-sync-repository.test.ts` 和 `sqlite-read-queue.test.ts`。验证历史待同步库、批次间首页读取、中断与并发恢复，以及 `createDatabaseScope` 合入后的调用和重入防护。
- `cloud-sync-engine.test.ts` 和 `cloud-sync-clear.test.ts`。验证首轮 bootstrap、空闲前台退避、本地写入立即唤醒、SQLite BUSY 有界重试、云端 reset 和代次清理。
- `app-lifecycle-refresh.test.tsx`、`home-snapshot.test.tsx` 和 `ui/cloud-sync-settings.test.tsx`。验证后台暂停与前台恢复、首页快照，以及同步和清除入口。
- 核对 SQLite 迁移号连续且无冲突，从带有旧清单及待同步记录的库升级并重复迁移。重跑 typecheck、lint、架构审计和 `git diff --check`。
- P1-10 的冲突提示或恢复入口待产品行为确认，沿用第二批的本地错误重试策略。
