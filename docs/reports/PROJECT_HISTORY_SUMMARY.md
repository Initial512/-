# 项目历史总结

本文是项目决策和阶段结果的历史摘要，不维护当前工程状态，也不作为产品版本权威来源。当前工程状态见 [项目进度与交接](../../项目进度与交接.md)；产品版本、APK 哈希、证书和当前发布门槛只见 [PRODUCT_BASELINE](PRODUCT_BASELINE.md)。摘要中的测试结果均标注其历史时点和证据类型。

## 1. 关键提交时间线

| 阶段 | 提交 | 长期保留的决策或结果 |
|---|---|---|
| App.tsx 重构基线 | 6bec7ac | 0.3.1 源码基线；App.tsx 当时 721 行。 |
| App.tsx 阶段 1–5 | a771a67、20250e2、ed8d51b、0a7cb61、b4a37f7 | 分离导航/启动、快照、队列与生命周期、拍照流程、路由和覆盖层；阶段 5 当时 App.tsx 为 105 行。 |
| B4 边界整理 | de50f93、6081d09、a612cce、ed96615、510be45 | 维护锁、首页/生命周期查询、拍照 Hook 的 persistence 访问、废弃 consent 清理和 Feature 到 App 边界收敛。B4-3 原报告见 [B4-3 实施报告](architecture-remediation-b4-3-implementation.md)。 |
| C 数据和照片安全 | 879a86b、350cede、9eb6e81、245ba59、3a46da1、ccf5b22、0b88e91、b802b82、8590f9e、bbab42f | retention、AI 删除/发送竞态、用户文本清理、照片文件删除重试、PhotoTempStore、释放幂等、ARM64 测试优化和重拍恢复。 |
| C-Final | 审计基线 bbab42f | 审计认为 B4-4 的两条架构边界已回归，要求修复 Camera Feature 依赖及 Persistence 反向依赖；正式发布仍受签名、真实旧库、照片边界和正式 R8 验收阻挡。原件见 [C-Final 审计](architecture-remediation-c-final-audit.md)。 |
| D0 | 428098b | CameraPhotoPort 注入、Persistence 初始化协调迁移、直接 AST 守卫和当前生产 Metro Bundle 检查。 |
| D-Final / D0.1 | D-Final 临时探针；最终 D0.1 提交 fd24e74 | D-Final 发现 Feature → UI → Infrastructure 绕行；维护者批准 Features 可经 Application 到 Infrastructure，但不能经过 UI 等其他首个出口。D0.1 建立传递依赖图、诊断不可解析内部依赖并保留精确例外。见 [D-Final 审计](architecture-remediation-d-final-audit.md)、[D0 实施](architecture-remediation-d0-implementation.md)、[D0.1 实施](architecture-remediation-d0-1-implementation.md)。 |
| 最终源码合并 | 3ab94731c1d92d35360badae5cf4b63619b19566 | 实验分支六个原始提交以 no-ff 合并进 master；历史保留 D0/D0.1 与受控照片生命周期实现。 |
| 产品基线与文档 | a054564、7274bb4 | 建立内部产品基线和文档卫生记录；具体产品版本/产物值只维护在 PRODUCT_BASELINE。 |

## 2. App.tsx 分层重构

这轮重构目标是将导航、启动、快照、队列、生命周期、详情和拍照异步状态从组合根中分离，同时保持原有 Effect 次序、异步失效保护和授权流程。阶段结果来自此前各阶段报告；本摘要只保留职责和关键提交。

| 阶段 | 提交 | 提取内容 | App.tsx 当时行数 |
|---|---|---|---:|
| 源码基线 | 6bec7ac | 重构起点 | 721 |
| 1 | a771a67 | 路由常量、共享类型、启动回退、导航 Hook | 685 |
| 2 | 20250e2 | 本地快照与 App 启动 Hook | 577 |
| 3 | ed8d51b | 队列、系统生命周期、餐食详情 Hook | 419 |
| 4 | 0a7cb61 | 拍照/相册/补记/保存 Hook | 277 |
| 5 | b4a37f7 | AppRouter、MealRoute 与四个覆盖层 | 105 |

阶段报告当时的验证是 Node 466、Jest/RNTL 211；补充生命周期集成测试后为 Node 466、Jest/RNTL 212。它们是当时的自动化结果，不是当前测试数量或设备验收。后续 B4-3 将 usePhotoCapture 对 persistence 的查询移入 Application；详见 B4-3 报告。

### 设计演进与历史审计

- 第二轮选择 C「月白」作为早期视觉方向，Round 3 精修；Round 4 于 2026-10-29 冻结了 31 个页面（29 个自定义页面和 2 个系统页面）的旧导航/交互与月白视觉。Round 4 原件仍受基线哈希清单保护；当前视觉已经由 Orea 浅色规范取代，冻结画面不代表 31 个页面都已实现。
- 2026-10-31 的 CR-HOME-NAV-01 调整首页导航和照片入口，CR-PROFILE-01 把档案改为分步流程。原件保留在 docs/design/round-4；它们作为批准决策记录，若与源码冲突应以较新的实现和决定为准。
- Orea 在 v3–v13 迭代饮食、首页、建档和详情表达；Oura 深色和 Glass Lab 不作为当前产品方向。Round 5 的三套轻卡通视觉没有被选为生产规范；四份探索文档作为历史来源保留。归档后原预览链接失效，本轮将链接改指向唯一保留的 `docs/design/round-5/` 资源目录；`deliverable-manifest.json` 同时保留源文件 SHA-256/字节数，并记录修复后归档文件的当前哈希。它们不能覆盖 `docs/DESIGN.md`。
- 第一轮 SCREEN_SPEC.md 留存了建档页键盘避让、全表校验和错误字段移焦，以及列表虚拟化、日期切换时拒绝过期请求、返回时恢复滚动位置等历史交互约束。它是历史补充规格，不是当前已实现或当前验收的证明。
- 早期审查决策包括统一版本来源、把明确未发送与送达不确定区分、Key 测试不自动唤醒旧授权任务、费用请求逐任务确认。历史审查的数字只代表当时的测试/源码快照；当前未结债务以产品基线为准。Wave1、0.2.x 的发布与人工验收原件仍在历史归档中。

## 3. 架构边界与安全决策

### B4

- App 是组合根；Feature 不承担数据库 Repository 查询。阶段提取分别收敛 maintenance lock、首页与生命周期读模型、拍照状态和路由装配。
- D0 前的边界约定要求生产 Features 不直接依赖 App 或 Infrastructure，Persistence 不依赖 App。B4-3 将重拍读取、更新和删除资格查询交由 Application 用例。
- C-Final 通过源码追踪指出：C2-3-2c 又让 MealCameraScreen 直接依赖 Infrastructure，且 expoSqlite 依赖 App 的初始化恢复工具。两项均列为 P2。

### D0 与 D0.1

- D0 把 CameraPhotoPort 放在注入边界，CameraOverlay 作为 App 装配点；PictureRef 获取、保存、释放封装在 Infrastructure 适配器中。shareInitialization 移至 Persistence 同层初始化模块；失败后清除共享 Promise 以允许重试。
- D0 建立 TypeScript AST 直接依赖守卫并将 npm run audit、生产 Metro Bundle 检查接入 verify。D-Final 随后在临时副本通过 auditBridge 复现传递路径绕行，故直接边检查不足以构成完整守卫。
- D0.1 将 Features 从自身模块边界的第一个出口分类：出口为 Application 时允许继续到 Infrastructure；经过 UI 或其他中间层后再到 Application/Infrastructure 仍禁止；Features 不能到达 App，Persistence 不能到达 App。App 与 Application 可直接装配/使用 Infrastructure。
- D0.1 报告记录此前严格规则下 162 条路径被重新分类：141 条直接进入 Application，21 条先经过其他 Feature、但首次离开边界也进入 Application；批准规则下无违规或无法分类路径。独立 auditBridge 反向探针退出 1 并输出完整依赖链。
- D0、D0.1 验证均是本机源码、AST、Node/Jest 与 Metro；不等于真机照片验收或正式 APK 发布验收。

## 4. SQLite schema v1–v9 与事务约束

迁移按版本递增追加；已发布 SQL 不应被原地改写。每个迁移及 schema_migrations 版本记录在同一 SQLite 事务提交。迁移失败回滚并关闭连接，初始化共享 Promise 重置后可重试；重复启动依据已记录的最大版本跳过完成项。

| 版本 | 主要变更 |
|---|---|
| v1 | 餐食、照片元数据、AI 任务和应用设置；照片路径及主键/幂等键约束。 |
| v2 | 食物营养数据和营养目标计划。 |
| v3 | 本地健康档案、目标计算输入快照、计划版本和确认信息。 |
| v4 | 逐任务费用授权与请求尝试记录。 |
| v5 | 餐食用户说明字段。 |
| v6 | 可重试清数据进度、食物来源照片/任务归因与一致性触发器。 |
| v7 | 高频餐食、任务、授权及照片查询索引。 |
| v8 | AI job photo_id 查询索引。 |
| v9 | 独立 retake_operations 表及 pending 恢复索引；operation_id 主键、new_meal_id 唯一，记录状态、次数和错误。 |

retake_operations 不对旧/新餐食建立级联外键。这样删除旧餐食不会连带删除恢复意图；清空所有用户数据时由 clearData 明确删除此表。

D0、D-Final 和 C2-3-2c 报告记录了以测试构造的真实 SQLite 文件和合成 v8 schema 验证新库、重复迁移、中断回滚/重试以及餐食、照片、任务、授权数据保留。没有经核验的真实用户 v8 数据库样本；正式旧库 v8→v9 原位升级仍是 UNVERIFIED。

## 5. 照片生命周期与重拍恢复

- Android 系统 Photo Picker 的单选/多选结果是 content URI。原生层通过 ContentResolver 直接流式读取至 PhotoTempStore，不先生成 Expo ImagePicker 缓存副本；原始 URI 不作为正式餐食照片路径。
- Camera PictureRef 与 ImageManipulator ImageRef 在原生适配器边界解析为 SharedRef<Bitmap>；按 Expo SDK 对应类名校验后直接保存，引用在使用完成后释放。JS 不接收默认缓存图片后再复制。
- PhotoTempStore 将输入写到 .part，flush/fsync 后原子 rename 并登记稳定文件 ID；验证 session 与 canonical path；临时 session 和正式照片目录分别恢复/清理。正式化后数据库只保存正式相对路径和 SHA/大小等元数据。
- v9 重拍流程把新餐食、照片、AI job 和 pending 意图放在同一事务。恢复阶段先复核新记录、local_saved 照片、主图大小/SHA、缩略图和旧餐食删除资格；同一数据库事务内软删旧餐食并将意图完成，提交后才删旧照片。新数据不完整时保留旧餐食；文件/数据库瞬时错误保持 pending 并允许后续重试；操作和恢复幂等。
- “旧餐食已删除、completed 尚未写入”不应作为独立提交状态出现，因为两者在同一 SQLite 事务。操作表独立于 meal 外键，旧餐食已缺失时重复恢复可安全完成。

设备证据：C2-3-2c 原件记录 Redmi K60 / Android 15 / ARM64：Kotlin JVM 7 项、Android Instrumentation 21 项；Photo Picker 单选/多选/取消/顺序/三项上限/Activity 重建及导入正式化链路通过；PhotoTempStore 写入失败、恢复和正式文件隔离有 Instrumentation 证据。实际 Camera PictureRef 保存链路通过，但保存图像全黑，因此正常场景成像质量仍 UNVERIFIED。Picker 的 ACTION_OPEN_DOCUMENT 回退、真实 URI 授权撤销和同批 UI 部分失败未验证。

重拍设备过程终止：A 新餐食事务前、B 新餐食及 pending 提交后、D 启动恢复窗口有进程终止后的恢复证据；B 窗口由测试延迟辅助扩大。C 的删除与 completed 事务原子性有 SQLite 证据，但没有独立命中的真实进程窗口。不要将其写成四个进程窗口均通过。

## 6. AI 任务、费用授权和异常恢复

AI job 状态包括 queued、processing、retry_wait、completed、failed_final、cancelled。逐任务 consent 状态包括 granted、revoked、delivery_uncertain；request attempt 状态包括 reserved、not_sent、failed、succeeded、delivery_uncertain。

- 用户明确同意并通过 Key 实例、剩余额度、网络和配置校验后，队列才允许发送。任务幂等键约束同一照片与 prompt 版本的重复任务。
- reserved 表示本地预留，不证明请求已送达。可以确认未发送时，将该 reserved attempt 只退款一次并记 not_sent。
- 请求送出后明确失败不退款；送达状态不确定时保留额度且不自动重发；成功才记录 succeeded。取消、Key 变化或配置变化在发送前会再次复核。
- 删餐与发送启动由写事务复核串行化；已删除餐食的迟到结果会被拒绝。删餐同时清理餐食说明、任务说明和模型诊断摘录；活动餐食终态文本的保留时间另列为延期隐私债。

这些决策由 C-Final、D-Final 及相关 queue/retention 测试报告记录。Mock/SQLite 测试不代表调用真实 DeepSeek 或验证第三方服务端行为。

## 7. 历史验收、内部 APK 和未验证边界

内测 APK 的当前产品版本、APK 文件大小、SHA-256、证书 SHA-256 和静态审计只在 [PRODUCT_BASELINE](PRODUCT_BASELINE.md) 维护；构建流程及早期产物对比见 [build-and-release](build-and-release.md) 和 [APK-1 报告](../../health-ai-app/docs/reports/apk-1-arm64-internal-build.md)。0.3.2 用户确认的是真机总体验收通过；没有独立逐用例报告，不能把单项设备场景外推为 PASS。

C2-3-2c 的设备报告是受控照片路径验收；后续 0.3.2 用户总体验收与它不是同一报告或同一测试范围。正式内测真实旧库迁移、production 签名连续性、正式 applicationId 的 R8 运行时、正常场景相机画质与 EXIF 像素方向、Picker 回退/失效 URI/批次部分失败仍需按产品基线独立验收。

D0 锁时长测试在本机 Node v24、真实 SQLite 文件和 WAL 下运行生产事务，通过注入 SecureStore/网络等待与文件操作等待测量 BEGIN IMMEDIATE 至 COMMIT 的持有时间；不是 Android 设备时延。

| 路径 | 写锁区间中位数 | 结论 |
|---|---:|---|
| reserveRequest 无额外等待 | 0.30 ms | 同连接读写等待约 0.22/0.26 ms。 |
| reserveRequest 注入 90 ms / 300 ms 校验延迟 | 94.49 / 304.38 ms | 慢校验在事务内，会近似等时阻塞同连接读写。 |
| finishRetake 8 MiB 文件，无等待 | 3.27 ms | 本机样本常规时间较短。 |
| finishRetake 8 MiB，文件调用注入 30 ms / 100 ms | 98.53 / 317.30 ms | 慢文件 I/O 延长写锁；建议后续评估事务外校验并在事务内复核状态与文件身份。 |

## 8. 延期技术债与正式发布边界

以下是架构审核时确认的延期项；当前处置和发布优先级以 PRODUCT_BASELINE 为准：

- mealRepository 职责集中。
- reserveRequest 慢校验、finishRetake 文件校验位于 SQLite 写事务，慢 I/O 会造成同连接排队。
- PhotoTempStore 的 releasedFileIds 墓碑集合只增不清，长期进程内存影响未量化。
- replacement_files_incomplete 可能长期 pending；保留旧餐食是安全优先策略，但需要人工或可收敛的终态。
- claimNextJob 对 photo.status 的过滤不完整，缺图任务可能多走一次本地领取/失败流程；审核未证明额外收费。
- 活动餐食 task_description/raw_content_excerpt 清理策略仍需明确；删餐路径会清理历史墓碑文本。
- Release 仍可能包含开发客户端类；需要在最终候选包复查可达组件和暴露面。
- Android 版本号的 Expo/package 与生成 Gradle 配置存在漂移风险；生产前须核实单调递增。
- 真实旧库 v8→v9、production 签名/覆盖升级、正式 R8 运行时、备份与恢复策略均未完成正式发布验收。

D-Final 还在其审核时点列出识别摘要边界和覆盖率基线缺失；本轮只整合当时记录，不将其当作重新检查后的当前结论。

## 9. 原始证据目录

以下 D 类原件保留用于追溯，历史总结不能替代原始报告。归档中的设备路径、日志与截图可能含隐私；未脱敏前不要公开或推送到不受控位置。

### 当前报告目录

- [B4-3 实施](architecture-remediation-b4-3-implementation.md)
- [C2-3-2c 最终实施](architecture-remediation-c2-3-2c-final-implementation.md)
- [C2-3-2c 真机验收](architecture-remediation-c2-3-2c-final-acceptance.md)
- [C-Final 审计](architecture-remediation-c-final-audit.md)
- [D0 实施](architecture-remediation-d0-implementation.md)
- [D0.1 实施](architecture-remediation-d0-1-implementation.md)
- [D-Final 审计](architecture-remediation-d-final-audit.md)
- [测试与验收合并册](test-and-acceptance.md)
- [构建与发布合并册](build-and-release.md)
- [APK-1 内部构建](../../health-ai-app/docs/reports/apk-1-arm64-internal-build.md)
- [卸载后队列恢复补充验证](refactor-lifecycle-integration.md)

### 原始 D 类证据目录（32 份）

以下原件均保留；归档附件缺失状态不通过摘要或替代文件掩盖。

- 当前报告目录：
  - `docs/reports/architecture-remediation-b4-3-implementation.md`
  - `docs/reports/architecture-remediation-c-final-audit.md`
  - `docs/reports/architecture-remediation-c2-3-2c-final-acceptance.md`
  - `docs/reports/architecture-remediation-c2-3-2c-final-implementation.md`
  - `docs/reports/architecture-remediation-d-final-audit.md`
  - `docs/reports/architecture-remediation-d0-implementation.md`
  - `docs/reports/architecture-remediation-d0-1-implementation.md`
  - `docs/reports/build-and-release.md`
  - `docs/reports/refactor-lifecycle-integration.md`
  - `docs/reports/test-and-acceptance.md`
  - `health-ai-app/docs/reports/apk-1-arm64-internal-build.md`
- 历史归档：
  - `_archive/md-cleanup-2026-11-05/docs/MOONLIGHT_UI_ANDROID_TEST_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/docs/PROJECT_CLEANUP_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/docs/ui-implementation/BACKGROUND_ASSET.md`
  - `_archive/md-cleanup-2026-11-05/docs/ui-implementation/SOURCE_REVIEW.md`
  - `_archive/md-cleanup-2026-11-05/docs/ui-implementation/TRAE_ACCEPTANCE.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/ANDROID_MANUAL_ACCEPTANCE_023.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/DEPENDENCY_SECURITY_FIX_023_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/INTEGRATION_RELEASE_023_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/LOCAL_ANDROID_BUILD_023_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/M1_1_ANDROID_TEST_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/M1_2_ANDROID_TEST_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/RELEASE_023_BUILD_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_021_INTEGRATION_BUILD_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_ANDROID_TEST_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_D01_FIX_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_EAS_BUILD_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_NATIVE_CONFIG_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_NATIVE_TEST_BUILD_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_PREBUILD_REVIEW.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_QUEUE_AUTH_FIX_REPORT.md`
  - `_archive/md-cleanup-2026-11-05/health-ai-app/WAVE1_QUEUE_AUTH_REVIEW.md`

## 10. 报告来源与证据类型

本次从实验 Worktree 的未跟踪报告中只读找回 C-Final、D-Final、D0、D0.1 和 C2-3-2c 两份实施/验收原件，并将六份原件逐字节复制到本目录；源 Worktree 未修改。C2-3-2c 原件记录 Redmi K60 真机步骤；D0/D0.1 记录 AST、Bundle、写锁测量和自动化结果；C/D-Final 记录架构风险、关闭条件和未验证边界。它们与当前源码、Git 提交和产品基线分别对应不同证据范围。

归档报告原文中保留的本机绝对路径可能指向已不存在的临时资料；本仓库不提供替代内容。自动化测试、Android Instrumentation、真机 UI、进程终止恢复和真实用户旧库升级是不同证据层；本文只保留来源可定位的历史结果，不推测未记录的用例数量或通过范围。
