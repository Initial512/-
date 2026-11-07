# D0 架构准入整改与自动守卫

2026-11-07。D0 验证通过，具备提交 D 轮最终架构审核的条件，等待人工评审。

## Git 基线与交付

- 实施前分支为 `spike/c2-3-2b2-android-camera`，HEAD 为 `bbab42f`，master 为 `ccf5b22`。最近 15 个提交与 C-Final 基线相符。起始暂存区为空。
- 工作区原有 `health-ai-app/assets/moonlight-background.png` 删除和多份未跟踪文件，包括 C-Final 报告。历史删除仍在工作区，既有报告保留。
- 实施提交为 `428098b52319e1544f93e93b174cfce31a3a354a`，共 13 个代码、测试与脚本配置文件。此报告保留为未跟踪文件。

## P2-1 相机边界

`MealCameraScreen` 通过必填的 `CameraPhotoPort` 接收拍摄与释放操作。`CameraOverlay` 作为 App 组装点，注入使用既有 PhotoTemp 基础设施的实现。Android 的 PictureRef 由适配器获取，经 `ExpoPhotoTemp.savePictureRef` 进入 PhotoTempStore，SharedRef 由适配器在 `finally` 中释放。页面卸载后收到的文件由 Feature 调用注入的释放函数归还。上层同步抛出时也会归还，既有 App 回调仍负责因路由或阶段变化而拒收的照片。

非 Android 分支继续按原参数调用 `takePictureAsync`。权限、预览、正式照片路径、重拍和 AIJob 调度沿用现有实现。Application 没有新增 React Native 或 Expo 依赖。新增的五个组件用例覆盖成功、失败、取消、卸载和上层异常拒收。既有相机策略测试将拍摄参数断言迁到 App 组装点，并补充 Android 保存与 SharedRef 释放断言。P2-1 关闭。

## P2-2 Persistence 初始化边界

`shareInitialization` 原样迁移到 `src/infrastructure/persistence/initialization.ts`，由 `expoSqlite.ts` 同层导入。共享 Promise、并发去重、失败后重试，以及连接建立、迁移和迁移失败后关闭的顺序均沿用原语义。App 的 `createLocalReader` 和 `retryLocal` 仍属于 App。本轮更新测试导入，原有去重和重试断言通过。Persistence → App 直接依赖为零，P2-2 关闭。

## 自动守卫与生产 Bundle

- `npm run audit` 使用 TypeScript Compiler API 建立 AST，按项目 tsconfig 解析相对路径、文件扩展、目录 index、路径别名和平台后缀。检查 import、类型导入、export from、动态 import、require 与 TypeScript 的 import type expression 和 import equals。受限目录中的计算式模块引用需要改用字面量才可通过。违规输出文件、行号、方向、原始 specifier 与目标路径，退出码非零。
- 生产 Features 禁止直接依赖 App 和 Infrastructure。Persistence 禁止直接依赖 App。诊断例外按三个具体入口文件集中定义，测试目录位于检查范围之外。例外入口附近的新模块依然受检查。守卫覆盖源文件的直接依赖边，生产可达性另由实际 Metro 导出核验。
- 三个 Node 守卫测试覆盖正反例与旧 Camera 导入回归。另在临时副本给实际 `MealCameraScreen.tsx` 加回 `androidPhotoTemp` 导入，运行 `npm run audit` 得到退出码 1，并指出第 1 行 Features → Infrastructure。
- `npm run audit:bundle` 以 Android、生产模式和 preview 配置运行真实 Expo Metro export。关闭两个内部入口开关，生成 minified JS 和外部 sourcemap，脚本结束时清理专用临时目录。本次 JS 为 1,656,273 字节。Source map 确认 `index.ts` 与 `App.tsx` 可达，三个诊断屏都由各自空桩替换，测试传输层由 `productionTransportGate.ts` 替换。真实诊断模块、测试目录及七个诊断专属标记均未出现。
- `npm run verify` 依次执行 TypeScript、ESLint、AST 守卫、Node、Jest、密钥扫描和生产 Bundle 检查。Bundle 验证范围为 Metro JS 与模块隔离。

## P3-1 与 P3-2 写锁测量

在本机 Node v24.22.1 使用真实文件 SQLite、WAL 和生产 `createSerializedDatabase` 调用原始用例。以底层 `BEGIN IMMEDIATE` 成功到 `COMMIT` 完成为锁持有区间。外部校验开始时向同一个序列化连接提交一个 SELECT 和一个 INSERT，分别计时至返回。第二连接在同一窗口读取实际餐食表成功，申请写事务返回 `database is locked`。每个场景使用独立临时库重复 5 次。P3-2 通过实际文件 stat、读盘与 SHA-256 检查已落盘的合成照片数据，慢路径分别在两次 size 和一次 hash 前注入等待。

以下单位为毫秒。锁区间列为中位数及最小至最大值，读写列为中位数。

| 场景 | 写锁区间 | 同连接读等待 | 同连接写等待 |
| --- | ---: | ---: | ---: |
| P3-1 无人工等待 | 0.30（0.25–0.42） | 0.22 | 0.26 |
| P3-1 三段校验共注入 90 ms | 94.49（93.89–95.37） | 94.61 | 94.88 |
| P3-1 三段校验共注入 300 ms | 304.38（302.38–305.27） | 304.50 | 304.86 |
| P3-2 1 MiB，无人工等待 | 1.43（0.88–1.80） | 1.28 | 1.35 |
| P3-2 8 MiB，无人工等待 | 3.27（3.13–4.27） | 3.18 | 3.23 |
| P3-2 8 MiB，每次文件操作注入 30 ms | 98.53（97.74–99.79） | 98.42 | 98.51 |
| P3-2 8 MiB，每次文件操作注入 100 ms | 317.30（315.47–318.71） | 317.17 | 317.43 |

**P3-1**。`reserveRequest` 在写事务内等待 validate。当前生产调用会读取网络连通状态和 Key 存储，并检查中止及维护状态。注入延迟说明慢校验会直接阻塞同连接读写。建议后续单独设计事务外的慢检查和事务内的状态复核，保留费用授权、Key 更换、餐食删除和发送前保护的并发约束。本轮保留事务实现。

**P3-2**。`finishRetake` 在写事务内执行两次 size 和一次 SHA-256。常规本机样本的耗时较短，慢 I/O 下约等长阻塞同连接。可以后续评估事务外预校验，但事务内需复核 pending、替换记录、文件路径及身份，并证明清理或文件替换无法使事务外结果过期。本轮保留原子软删除与完成标记实现。

这些数据用于证明延迟如何传递到锁持有时间。注入等待与本机文件样本不代表 Android SecureStore、网络或真实设备文件系统的耗时分布。剩余性能风险是两个路径在慢 I/O 时造成连接排队。

## 最终验证与准入

| 项目 | 结果 |
| --- | --- |
| `npm run verify` | PASS，退出码 0 |
| TypeScript | PASS |
| ESLint | PASS，0 error，1 条既有 warning，位于 `__tests__/ui/records-injection.test.tsx:2` 的未使用 `screen` |
| Node | PASS，520 通过，0 失败，0 跳过 |
| Jest | PASS，31 个套件、289 个测试，0 失败，0 跳过 |
| 密钥扫描 | PASS，401 文件，未发现疑似真实 DeepSeek Key |
| `git diff --check` 与提交检查 | PASS |
| AST 架构守卫 | PASS，旧 Camera 依赖的反向验证返回 1 |
| 当前生产 Metro Bundle | PASS，生产入口和四个替代模块可达 |

两项 P2 均关闭。Features → App/Infrastructure 与 Persistence → App 的直接依赖已加入自动守卫，生产 Bundle 隔离也纳入 verify。P3-1/P3-2 已测量并记录剩余风险，D0 具备进入 D 轮最终架构审核的条件。
