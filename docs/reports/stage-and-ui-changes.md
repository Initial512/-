# 阶段实施与 UI 变更合并册

本册汇总 Round 4 / Wave 1 实施、0.1.3 与 0.2.x 期间的 UI 微调、Git 基线与 2026-10-28 清理记录，由 8 份原始报告合并而成（合并日期 2026-11-05）。

- 当前项目状态（版本、测试数、构建与验收）以 [`../../项目进度与交接.md`](../../项目进度与交接.md) 为准；本册各节保留原报告时点的口径。
- 原报告已归档到仓库根目录 `_archive/md-cleanup-2026-11-05/`；本册只做收录与交叉标注，不改写原始结论。
- 文中“完成”仅指原报告记录的范围；凡原文标为 NOT_TESTED / MANUAL_REQUIRED 的项目，均未验收。

## 一、收录来源

| 文件名 | 日期 | 阶段 / 版本 | 一句话结论 |
|---|---|---|---|
| `docs/WAVE1_IMPLEMENTATION_REPORT.md` | 2026-10-29 | Round 4 Wave 1 / 0.2.0（5） | 代码完成、162/162 自动化通过；未做 EAS 构建、未装机，17 项真机清单一律未测 |
| `docs/ROUND4_IMPLEMENTATION_PLAN.md` | 2026-10-29 | Round 4 计划 v1.0 | 已确认的波次、7 项决定、迁移与回滚方案；只是计划，不代表已实现 |
| `docs/GIT_BASELINE_PLAN.md` | 2026-10-29 复核（原 2026-10-28） | Git 基线 | T1、A1–A6 与 8 个标签已执行；提交 B（忽略规则）仍待用户确认 |
| `docs/PROJECT_CLEANUP_REPORT.md` | 现行 2026-11-03；历史 2026-10-28 | Round 5 清理 / 0.2.3（8） | 现行仅删除 1 个 `package-lock.json`（90 字节）；54 个文件删除属 2026-10-28 历史记录 |
| `docs/MOONLIGHT_UI_REPORT.md` | 2026-10-27 | 0.1.3（4）月白 UI | 121/121、Expo Doctor 20/20、云构建 `abcef90a` 完成；真机截图/模糊/触控/TalkBack 未执行 |
| `health-ai-app/HOME_NAV_UI_CHANGE_REPORT.md` | 2026-10-31 | CR-HOME-NAV-01 | 首页改为记录/相机/我的三个独立圆钮；228/228 通过，未构建、未真机验收 |
| `health-ai-app/PROFILE_UI_CHANGE_REPORT.md` | 2026-10-31 | CR-PROFILE-01 | 健康档案改五步流程；240/240 通过，原生编译/新 APK 与真实 UI/TalkBack 均 NOT_TESTED |
| `health-ai-app/SPLASH_SCREEN_OPTIMIZATION_REPORT.md` | 2026-11-03 | Android 冷启动 / 0.2.3（8） | 366/366、本地 Release 测试 APK 已产出；Android 12/16 冷启动与恢复仍待人工确认 |

## 二、Wave 1 实施（0.2.0/5）

原报告状态：**代码完成，待 TRAE 真机验收**。没有做 EAS 构建，没有安装到任何手机；本册不将其写成“已完成验收”。

| 项 | 内容 |
|---|---|
| 分支 | 本地 `round4/wave1`，没有推送，没有改写历史 |
| 起点 | 设计冻结 `20f18f8`（标签 `design-round4-frozen`）；App 代码与 0.1.3 `5e3bc82` 相同 |
| 代码提交 | `12a552c`（40 个文件，+2313 / −821）；另有一次单独提交把报告与记录页一句文案回到稿件原文 |
| 数据库 | 没有改结构：迁移仍是 v1–v3（`migrations.ts` 未动），只新增只读查询 |
| DeepSeek | 识别协议、提示词、营养公式、任务队列语义均未改；仅新增“测试 Key”一次请求 |

### 2.1 交付范围

| 范围 | 交付内容 |
|---|---|
| F-01 / F-02 | F-01：新增 `features/meals/mealStatus.ts`，照片 / AI / 营养分开判断；`foodRecognition.ts` 新增 `summarizeRecognition`，首页、记录、详情大字与读屏统一使用；删除旧 `statusText`。F-02：首页改为“滚动内容区 + 独立占位 dock 区”，dock 不再 `position: absolute`，去掉固定 126 的补白；整页框架底部动作区同样在滚动区外 |
| 返回栈 | 新增 `app/navigation/stack.ts`（纯函数栈 + 后进先出拦截器）与 `BackContext.tsx`；`App.tsx` 只注册一次系统返回键，页面不再各自监听 |
| 共享组件 | 新增 `ui/moonlight/Page.tsx`（整页框架、面板、设置行、开关行、提示条、空状态、胶囊按钮、状态标签、不透明确认框）；`Icon.tsx` 增加日历、钥匙、警示、盾牌、照片图标；`theme.tsx` 增加 `warning` 色 |
| 首页 | dock 只有拍照（居中）与记录；左侧为不渲染、不可点、读屏扫不到的占位；概况只从透镜打开；人物图标进入“我的”；“AI 未设置 · 去设置”条件行；最近一餐显示时间与状态 |
| 记录 | 新增 `features/records/`：整页记录、周日期条、全部/待处理、选日期 sheet（未来日期不可点）；`loadDashboard` 增加可选统计日参数；仓库增加 `listRecordDates` 只读查询 |
| 相册过渡 | 相册入口移到 R1“从相册补记”；预览与详情写“可能是导入时间”（按 `capture_source` 推出，完整来源字段留待 2a 波 v5） |
| 预览 / 详情 | C2 去掉相册键，保存与识别分两步写，没 Key / 暂停时写“保存到本机”，相机被拒给“去系统设置”；D1–D8 详情分三处写、不可靠/照片丢失给“重拍”、D3 只放能用的项、D8 与“重新识别”用不透明确认框 |
| 我的 / Key | “我的”整页列出 AI 与 Key、健康档案与目标、隐私说明、减少透明效果、版本号；新增 `application/keySetup.ts` 与 `features/me/AiKeyScreen.tsx`，实现费用确认、取消不发请求、失败不标记已验证、替换失败保留原 Key、防重复点击 |
| 首次使用 | 新增 `app/startup.ts`：只有真正新装才进 W1；W1、M5 两个文字页；W1 → W2 → W3 → 首页；6 种已有数据情况不进 W1 |
| 内部版隔离 | 工具页拆成 `InternalDiagnosticsScreen`；`featureFlags.ts` 只认 `EXPO_PUBLIC_INTERNAL_BUILD === "true"`；`eas.json` 中 development 为 `"true"`、preview 为 `"false"`；危险操作在执行层再判断 |
| 无障碍 | 新图标按钮有中文读屏名；确认框 `accessibilityViewIsModal`；sheet 关闭后焦点回原处；行高 ≥ 56、按钮 ≥ 48；2 倍字体时确认框按钮换行 |
| 版本交付 | 0.2.0 / versionCode 5，`app.json`、`package.json`、`package-lock.json`、`src/app/version.ts` 一致性测试 |

### 2.2 验证数字（实际运行输出）

| 检查 | 结果 |
|---|---|
| 基线 `npm run verify`（W1-00，改动前） | 121 个测试全过（11 个测试组）；扫描 276 个文件未发现疑似真实 Key |
| 最终 `npm run verify` | typecheck 0 错误、lint 0 问题、**162 个测试全过**（原 121 + 新 41）；扫描 294 个文件未发现疑似真实 Key |
| 旧测试 | 一条未删；`ui-presentation.test.ts` 2 条断言改写（原断言正是 F-01 缺陷本身） |
| `npx expo install --check` | **不通过**：5 个包有补丁版本差异（expo 58.0.19→~58.0.21、expo-dev-client 58.0.15→~58.0.17、expo-file-system 58.0.11→~58.0.13、expo-image-manipulator 58.0.15→~58.0.16、react-native 0.88.0→0.88.1）；`npx expo-doctor` 20 项中 19 项通过，失败项即上述版本差异 |
| 设计规范一致性 | 57 句关键文案逐句比对，57 / 57 都在；结构守门测试 8 条全过 |

### 2.3 17 项真机清单：全部 NOT_TESTED

原报告第 7 节列出 17 项，执行前提是“用户同意后才做 EAS `preview` 构建”。报告明确记录没有构建、没有装机，因此以下 17 项在原文中均为 **NOT_TESTED**，不是通过。

| # | 检查 | 通过标准（摘要） |
|---|---|---|
| 1 | 覆盖安装 | 0.1.3 数据全在；不进 W1；旧 Key 显示“未测试”，识别照常 |
| 2 | 新装 | W1 → W2 → W3 → 首页；“稍后建档”可进首页；W1 按返回退出 |
| 3 | F-01 | 四处说法一致；不可靠图不出现“食物已识别”，给“重拍” |
| 4 | F-02 | 1× / 1.3× / 2×，手势与三键导航下首末项完整可见，dock 不盖内容 |
| 5 | dock | 只有拍照与记录；左侧空位无反应，TalkBack 扫不到 |
| 6 | 返回键 | 菜单 → 记录 → 首页的关闭顺序；删除后回记录；首页返回退出 |
| 7 | 没 Key 拍照 | 预览写“保存到本机”，详情“等待设置 AI Key”，无网络请求 |
| 8 | 保存 Key（有排队照片） | 先弹费用框；取消零请求、Key 不保存；同意只发 1 次测试 |
| 9 | Key 测试失败 | 无效 Key 不保存；替换保留原 Key；断网保存为“未验证”且不启动队列 |
| 10 | 连点 | “同意并测试”只产生一条 `key.test_request` |
| 11 | 删除 Key | 先确认；删除后已有记录都在 |
| 12 | 删除一餐 | 识别中多一段收费说明；删后不复活；照片张数正确 |
| 13 | 记录页 | 换日期、未来日期不可点、待处理筛选、空的一天、补记时间标签 |
| 14 | 相机被拒 | 写原因，“去系统设置”可打开系统设置，不崩 |
| 15 | TalkBack | 各页按钮有中文名；sheet 关后焦点回原处；确认框只读框内 |
| 16 | 正式版隔离 | preview 构建无“内部诊断”，找不到并发提交/删除照片文件 |
| 17 | 其他 | 深色主题可读（含警示色）；减少透明；断网恢复队列；实时模糊不超过 2 块 |

### 2.4 未完成项

| # | 项 | 原文说明 |
|---|---|---|
| 1 | 真机验收 | 没有构建、没有装机；F-02、TalkBack、返回手势、深色主题只能真机确认 |
| 2 | Expo 补丁版本差异 | 5 个包落后补丁版本；升级会动原生依赖，需要新的 development build，建议单独决定 |
| 3 | 小屏 320dp | 只用 flex 与换行，没在真机或模拟器上看过 |
| 4 | “本月调用 · 费用”与预测性返回手势 | 费用行没做（不在第一波）；返回手势没改设置，Android 14+ 需要实测 |

## 三、Round 4 实施计划

原文状态：v1.0 · 2026-10-29 · **已确认**（v0.1 同日出稿）。本文件只是计划，生产代码改动见各波次报告。文档顶部另有 2026-11-03 状态说明：当前版本 0.2.3/8、SDK58/RN0.88.1、SQLite v5、Orea UI 与本地 EAS 构建以当前源码和权威进度为准；旧版本、月白视觉、测试数量和云构建状态仅适用于原记录时点。

起点：Android 0.1.3（versionCode 4），提交 `5e3bc82`，标签 `v0.1.3-moonlight`；技术栈 Expo SDK 58、RN 0.88、React 19.3；迁移到 v3；`node --test` 8 个文件 106 条；Git 每个任务一次本地提交，不推送、不改写历史。

### 3.1 波次、范围与依赖顺序

| 波次 | 优先级 | 范围 | 迁移 | 建议版本 |
|---|---|---|---|---|
| 1 | P0 | F-01、F-02；返回栈；首页两按钮 dock；R1/R2 整页；M1/M2/M3/M5 整页；W1–W3 首次使用；C2；D1/D2/D3/D7/D8 改排版；工具页下线 | 无 | 0.2.0（5） |
| 2a | P1 | 三种时间（§6.1）；R4 补记读取 EXIF 时间；D5；D3“改餐次与时间”；自动分餐次 A1 | v5 | 0.3.0（建议 7） |
| 2b | P1 | 体重表；T1、T2；H1 恢复三个按钮；T1 复核卡接 M3 | v6 | 0.4.0（建议 8） |
| 3 | P2 | M1-3：营养库、食物匹配、营养快照、摄入计算；D2/H1/H2/R1 显示真实估算 | 另定 | 另定 |
| 4 | P3 | T3 营养趋势 | 无 | — |
| 5 | P3 | 日报 T4、T5、M4（日报组 + 餐次组只读）、H1 日报行、日报通知 | v7 | — |
| 6 | P3 | M6 导出 / 加密备份 / 恢复；M7 清除本机数据 | 无 | — |
| 7 | P3 | D6 疑似重复、D1 疑似重复状态、D3 补拍（一餐多图） | v8 | — |
| 门槛 | — | PRD §10 评测、§7 安全、封闭内测 | — | — |

依赖与顺序：

- 按依赖顺序开发；功能没做好入口不出现（K4），不为画面完整先做空页面。每一波都能单独发版、单独回退；排在后面的波次不是取消。
- 2a 与 2b 互不依赖，可对调或并行；分开发版，出问题时便于定位。
- 第 5 波 AI 文字实际要等第 3 波：没有可靠营养快照的天只记“暂无足够记录”，不调用 DeepSeek。
- 第 3 波范围大，开工前单独出计划，先做营养数据许可审计。
- M7 清除不依赖别的功能，可提前到 2b 之后；提前则每加一张表都要加进清除清单（K9）。
- D-01 修复如获准另行构建，建议保留 0.2.1 / versionCode 6；原 2a 的 6、2b 的 7 因此顺延为 7、8；versionCode 随实际发布顺序递增。

### 3.2 已确认的七项决定（2026-10-29）

| # | 问题 | 决定 |
|---|---|---|
| 1 | 第一波相册入口 | 保留相册功能，入口移到 R1“从相册补记”；时间来源不确定时标“可能是导入时间”；2a 波 v5 再加完整来源字段 |
| 2 | M2“测试 Key” | 第一波做；所有可能收费的请求都要先得到用户明确同意 |
| 3 | 界面自动化测试 | 不加 Jest；用现有 `node:test`、纯函数测试与 TRAE 真机验收 |
| 4 | 内部版区分 | 用 `EXPO_PUBLIC_INTERNAL_BUILD`；只有 development 可打开，preview 与 production 明确关闭；代码严格判断字符串 `"true"`，危险调试操作在执行层再判断一次 |
| 5 | 导航 | 集中管理的最小自定义返回栈，不加导航原生依赖 |
| 6 | 28 天复核门槛 | 暂定复核期内至少 4 条、首尾相隔至少 14 天；2b 开发前再单独确认；只决定是否给建议，不能自动修改营养目标 |
| 7 | 版本号 | 第一波 0.2.0，versionCode 5 |

### 3.3 迁移与回滚策略

迁移均为**只加不改**：新表或可空新列，不删列、不改列含义、不重建现有表。

| 版本 | 波次 | 内容 |
|---|---|---|
| v4 | Wave 1（原文另处标“待验证”） | 新表 `job_cost_consents`、`job_request_attempts` |
| v5 | 2a | `meals` 加 `time_source`、`time_edited_at_utc`、`meal_type_source`；`meal_photos` 加 `taken_at_utc`、`taken_tz_offset_min`、`taken_at_source` |
| v6 | 2b | 新表 `weight_records` |
| v7 | 5 | 新表 `day_revisions`、`daily_reports`、`report_jobs` |
| v8 | 7 | `meals` 加重复状态/信号/合并字段；`meal_photos` 加 `phash`、`role`、`merged_from_meal_id` |

每次迁移的做法：

1. 迁移前用 `VACUUM INTO` 备份到 App 私有目录 `backups/pre-v{N}.db`；备份失败就不迁移，提示“数据升级没开始，原数据没动”。expo-sqlite 是否支持 `VACUUM INTO`，2a 开工时先在真机验证；不支持则关库后复制文件。
2. 一个版本一个事务，沿用 `migrate()` 的 `BEGIN IMMEDIATE` 与 `schema_migrations`。
3. 迁移后做 `PRAGMA integrity_check`、`PRAGMA foreign_key_check`，关键表行数与迁移前一致。
4. 失败时事务回滚，数据库停在上一版本；App 显示“数据升级没完成，原数据没动”和重试，不进入会写数据的页面。
5. 下一次成功启动后保留最近 2 份备份；备份含健康数据，要进 M7 清除清单；`allowBackup: false` 保持不变（0.1.3 已是 false）。

回滚约束：

- Android 不允许覆盖安装更低 versionCode 的包，装回旧版要先卸载并清空数据；因此**发版后不靠装旧包回滚，靠修复前进**。
- 只加不改的迁移让旧代码查询照常可跑；每次迁移都用上一版测试跑一遍新库结构来证明。
- 真要恢复数据，仅内部版提供“从迁移前备份恢复”，只给开发和 TRAE 用，不进正式版界面。
- 代码层面每个任务一次提交，用新提交撤销（`git revert`），不改写历史。

### 3.4 主要风险

| 编号 | 风险 | 处理 |
|---|---|---|
| R-01 | 自写返回栈与 Android 预测性返回手势的配合 | 只用 `BackHandler`，不改手势设置；`navigation.test.ts` + 真机返回键项 |
| R-02 / R-03 | 没有 RN 界面测试框架，界面回归只能靠真机；F-02 又与机型、字体倍率、导航方式相关 | 逻辑抽成纯函数；固定 TRAE 清单（决定 3 不加 Jest）；量 dock 实际高度，不写死，多组合真机测试 |
| R-04 | 读 EXIF 会把含 GPS 的全部 EXIF 交给 JS | 只在内存取时间字段后立即丢弃，不记日志、不进数据库；2a 波专项测试 |
| R-06 | M1-3 营养库的许可与数据量 | 第 3 波单独计划，先做许可审计 |
| R-07 | 日报通知要加 `expo-notifications` 原生模块 | 第 5 波单独验证；没权限也能在 App 内看 |
| R-08 | 加密备份的密码学库未选、未真机验证 | 第 6 波先验证；做好前不宣称“安全备份” |
| R-12 | 测试 Key、重新识别、日报都会产生用户自费 | 发请求前确认；重试设上限；日报只补最近两天 |
| R-14 | 迁移在真机上中途被杀 | 一版本一事务 + 迁移前备份 + 真机强杀测试 |
| R-15 | 内部版与正式版如何区分 | 决定 4；`entry-visibility.test.ts` 守门 |
| R-05 / R-09 / R-10 / R-11 / R-13 / R-16 | 28 天门槛未定、B1 份量歧义、依赖 4 项高危、相册过渡、SQLCipher 未验证、M4 餐次窗口细节缺失 | 分别留待 2b 前、第 3 波、发布前、决定 1、第 6 波前、单独变更单处理 |

## 四、UI 变更记录

四份 UI 报告均记录“代码/自动化完成”，但都没有完成真机验收；以下分别列出改动点、构建/验证状态与未测项。

### 4.1 月白正式 UI（0.1.3 / 4）

- 首页与结果页：月白环境光、玻璃圆形估算、真实最近餐食、图标操作；相机以 80dp 尺寸突出；所有按钮含右下角动作统一半透明玻璃。结果页显示本机真实照片、识别状态，缺失时待估算，有有效快照才显示数值/范围，部分估算明确提示；同一玻璃面板可展开食物线索/宏量/不确定性。
- 拍照衔接与回退恢复：复用原选图、私有落盘、事务入队、DeepSeek 识别与刷新；保存成功后可进入该餐，不要求普通餐食再次确认入账。SDK58 局部 `expo-blur`；API31 以下/高文字对比/会话减少透明效果走 frost；费用确认后才调用现有手动重排；菜单、原图、删除确认、档案与 AI 诊断工具均可访问。
- 原生细节：safe-area、中文无障碍标签、56/80dp 命中、按下/禁用/加载反馈、减少动画、详情/菜单焦点恢复、大字行布局；任意照片上的系统栏使用稳定底色。
- 保护范围：`src/domain`、`src/application`、`src/infrastructure` 逐文件与工作基线 HEAD 相同；未改 SQLite、DeepSeek、安全存储、图片处理、任务队列、营养目标/计算。

构建与验证：

| 检查 | 结果 |
|---|---|
| `npm run verify` | 121/121（原 110 + 新 11）；TypeScript、ESLint、密钥扫描通过 |
| Expo Doctor | 20/20 |
| Android Metro/Hermes export | 849 modules，原生 JS 与背景资源导出成功 |
| EAS 归档完整性 | 46 个生产输入逐文件 SHA-256 一致 |
| 云构建 | **FINISHED**，2026-10-27 19:57:12（Asia/Shanghai），0.1.3 / 4；Build ID `abcef90a-bfd1-46eb-8974-a172086bc6c3` |

真机未测：实际 Android 截图、模糊、触控性能、TalkBack **未执行**（无连接设备/模拟器）；既有依赖审计仍为 4 high，本轮未强制修复。云元数据 `gitCommitHash` 是基线 `adc39d2`，不能仅按该 SHA 推断 UI 内容，应以 Build ID、版本和 46 项 SHA 清单固定输入。

### 4.2 HOME_NAV（CR-HOME-NAV-01，2026-10-31；基线 `7062ee7d5c19e655b6d93518387a8d429f42243e` + 未提交 UI 修改）

- 移除右上“我的”和贯穿底部的胶囊材质；底部改为记录 56dp / 照片来源 80dp / 我的 56dp 三个独立圆形按钮，无可见横向容器背景、无按钮间全宽触控遮挡。
- 导航在滚动区外真实占位，底边留安全区 + 16dp；标题、日期、透镜、目标和背景保持原有布局。
- 中央按钮打开“记录这一餐”月白 Sheet，可选拍照、从相册选择或取消；关闭面板后派发原 picker；拍照走原权限处理，相册不额外请求相机权限；取消、遮罩、Android Modal 返回均只关闭；选图后仍进入原预览与保存，不绕过费用同意。
- 文件：`App.tsx`、`src/app/featureFlags.ts`、`MoonlightHome.tsx`、新增 `photoSourceFlow.ts`、`Sheet.tsx`、`wave1.test.ts`、新增 `home-navigation.test.ts`，以及设计变更记录与报告。
- 验证：`npm run verify` 退出 0，**228/228**（原 220 保留 + 新 8），0 skipped / TODO；`git diff --check` 通过。测试不是 RN 点击 E2E，也不是 Android 真机 PASS。

真机未测（用户统一构建后人工验证，全部待执行）：320/360/390/412dp 与平板宽度、1×/1.3×/2× 字体下的底边与安全区；路由返回顺序与按钮空隙触控；来源面板遮罩/返回/取消与外部 picker 时序；权限拒绝、相机/相册取消、选图成功与重拍；TalkBack 与深色/减少透明对比度；本机保存与收费确认分离。正式版本 BUILD BLOCKED 状态不因本轮 UI 单元测试而改变。

### 4.3 PROFILE（CR-PROFILE-01，2026-10-31；基线 HEAD `2d618f8ba35d25ac9c2d7f4a0d8238b11e6fc624`，未提交或推送）

- 长表单改为五步：“公式参数 → 生日 → 身高体重 / BMI → 运动频次 / 全天活动 → 健康目标”；继续复用原目标预览与明确确认。
- “我的”页显示精简概览并支持跳转编辑；首次建档与后续编辑复用组件、预填已有字段；只存年龄的旧档案不推断生日。
- 数据：复用 schema v4 `app_settings` 的版本化补充记录，无新增迁移；后续 v5 时间、v6 体重、v7 日报、v8 重复检测预约不变；补充记录异常时不凭空补全字段；旧确认目标完整保留，新目标必须重新预览并明确确认。
- 依赖：新增 `@react-native-community/datetimepicker` 9.2.1，锁文件仅新增对应包，未升级其他依赖；`app.json` 加入官方配置插件。

构建与验证：`npm run verify` PASS，**240/240**（原 228 保留 + 新 12，0 跳过/TODO）；日历、BMI、持久化/回滚/并发 revision 测试通过；`expo config --type prebuild --json` 解析插件成功（未执行 prebuild 写入）；autolinking 包含 `RNDateTimePickerPackage`；`npx expo install --check` 本机兼容表 PASS（网络禁用，官方在线最新要求 NOT_VERIFIED）。

真机未测：**原生编译 / 新 APK NOT_TESTED**（未构建、安装或操作设备）；**真实 UI / TalkBack NOT_TESTED**。用户人工验收 8 项全部待执行：多宽度与字体无裁切、减少透明/动态效果、原生滚轮（闰日/月底/未来日期/取消/系统返回）、键盘避让、TalkBack 顺序、空档案与旧年龄档案、旧目标编辑不变、合成档案故障注入。旧 APK 不含新模块，后续须在用户批准的统一构建中包含它。

### 4.4 Splash（Android 冷启动，2026-11-03）

- 底色与素材：**#FEF7EE / RGB(254,247,238)**，读取自项目原始 PNG 像素；`assets/brand/background.png` 的 1024×1024 全部像素均为该色且不透明，`icon.png` 背景/边缘一致，没有依据截图估色。直接复用 `assets/brand/foreground.png`（1024×1024 RGBA，透明背景、无圆角方框）；5 个原始品牌 PNG 逐字节比对 HEAD 未修改；桌面 icon 与 adaptiveIcon 配置未改。
- 布局：240×240 dp 居中 contain；素材自带透明留白，实际可见插画约 148.8×137.3 dp；alpha 包围框 `[194,219,829,805)`，缩放后最大非透明半径约 85.0 dp，在 96 dp 安全圆内；xxxhdpi 资源 1152×1152。
- 三层衔接：Android 系统启动画面（`Theme.App.SplashScreen`，`windowSplashScreenBackground` 奶油白，透明背板）；Expo Splash 插件（day/night 同色同图，默认自动隐藏）；RN 首屏 `AndroidStartupScreen`（同背景同素材，替换裸背景数据库 spinner，错误页也奶油白并保留重试）。启动主题与 `postSplashScreen` AppTheme 的 `windowBackground` 均为奶油白，覆盖原生窗口到 RN 首帧的空隙；无进度条、额外动画或人为等待。
- 修改文件：`assets/brand/startup.json`、`app.config.cjs`、`plugins/withAndroidStartupTheme.cjs`、`src/app/AndroidStartupScreen.tsx`、`App.tsx`、`__tests__/startup-appearance.test.ts`、`__tests__/ui/startup-screen.test.tsx`、`__tests__/native-test-build.test.ts`。
- 验证：`npm run verify` **337 Node + 29 RN = 366/366 PASS，0 skipped**（新增 5 项，上一轮 361 项保留）；Expo Doctor 20/20；官方 EAS 本地 archive inspect 128 文件一致；生成工程 values 与 values-night 均为 #FEF7EE；APK aapt2 `splashscreen_background=#fffef7ee`；昼夜 xxxhdpi 各 1152×1152；`git diff --check` PASS；Gradle 用时 2m24s。
- 测试 APK：`/Users/initial512/Desktop/AI健康APP/health-ai-app/artifacts/轻食记-0.2.3-splash-cream-test.apk`；包名 `com.aihealth.mvp`，0.2.3 / versionCode 8；大小 107,421,792 字节；**APK SHA-256 `b20683324890fee20c08381d81895efb16a532e7a204db780f6270cbf041d3d8`**；证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`；原始 HEAD `70459f28d2bf318a9b1d7dd07e56960682c84698`；输入快照 tar SHA-256 `dc8c389a1d8803421c85c62feea53d4c9ab869b8d829a22d49765d444db09ec5`；文件哈希清单 SHA-256 `5df1326a0aa32b78064eb2020202122c34e95eb7f9e55f8be189a839c474bb83`；锁文件 SHA-256 `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b`。
- 可追溯性限制：当前代码尚未提交，不能把 APK 声称为仅对应 HEAD；实际输入快照、全量 tracked diff 与日志存于 `docs/releases/splash-cream-023/`；无云构建、无推送。

真机未测（全部 MANUAL_REQUIRED）：Android 12 冷启动无圆角方框/裁切/蓝白闪帧；Android 16 edge-to-edge 状态栏、导航区颜色与深色图标对比度；两个版本日间/夜间重复；吉祥物居中、尺寸、留白与元素完整；后台恢复不重复进入加载画面（进程被杀则按冷启动检查）；Splash→初始化→首页无额外 spinner/进度条、数据库错误可重试；覆盖安装测试包后原数据与 Key 保留（同包名、同签名、同 versionCode 8，不卸载不清数据）。

目标确认页：四份 UI 报告均未给出该页的构建或真机结论；Profile 报告记原生编译/新 APK NOT_TESTED，清理报告将“确认页小屏”列为仍待真机项，故本册按**未构建、未验收**归档。

## 五、Git 基线

### 5.1 分支、HEAD 与标签

| 项 | 内容 |
|---|---|
| 当前分支（复核时） | `round4/wave1` |
| HEAD（复核时） | `584be59` |
| `master` | `20f18f8` |
| 远程仓库 / 暂存区 | **没有远程仓库**（因此不推送）；暂存区为空；未发现未跟踪生产代码 |
| 工作区遗留修改 | `GLASS_TECH_EVALUATION.md`、`PROJECT_PROGRESS.md`，本轮保留内容 |

已有 8 个标签（复核结论：无需重复打标签，Wave 1 未构建/未验收，不创建暗示发布或验收完成的版本标签）：

| 标签 | 指向 | 说明 |
|---|---|---|
| `m0-baseline-2026-10-27` | `629a36f` | M0 基线 |
| `v0.1.3-moonlight` | `5e3bc82` | Android 0.1.3（4）源码；EAS 构建 `abcef90a`；46 个构建输入 SHA-256 与 `moonlight-archive-check.json` 一致 |
| `design-round4-approved-2026-10-28` | `4e821ab` | Round 4 结构、三页高保真稿与视觉规范已确认 |
| `design-round4-batch1-approved` | `3c4c955` | 第一批已确认（7 个文件，不含 `renders/b1-*.png`） |
| `design-round4-batch2-approved` | 原文未记录提交号 | 第二批已确认，源文件与文档单独提交 |
| `design-round4-batch3-approved` | 原文未记录提交号 | 第三批已确认，源文件与文档单独提交 |
| `design-round4-batch4-approved` | 原文未记录提交号 | 第四批已确认，源文件、`VISUAL_SPEC.md` v1.4 与 31 屏审计单独提交 |
| `design-round4-frozen` | `20f18f8` | 设计冻结（Wave 1 报告记录该起点） |

### 5.2 提交分组与实际执行

| 步骤 | 提交 / 结果 |
|---|---|
| T1 | `v0.1.3-moonlight` → `5e3bc82` |
| A1 | `4e821ab` docs：11 个文件，按清单逐个路径 `git add`；T2 标签随之指向该提交 |
| A2 | `3c4c955` design：第一批 7 个文件，不含 `renders/b1-*.png`；标签 `design-round4-batch1-approved` |
| A3 / A4 / A5 | 第二、三、四批已确认，各自单独一次提交；不含对应 `renders/b2-*.png`、`b3-*.png`、`b4-*.png`；各自打标签 |
| A6 | 设计冻结：`DESIGN_FREEZE.md`、实施计划、PRD V3.4.1、技术设计、IA v0.3、DESIGN v0.6、VISUAL_SPEC v1.5、审计 v1.1、CHANGE_MAP、M4 文案；不含渲染图；标签 `design-round4-frozen` |
| Wave 1 代码 | `12a552c`（40 个文件，+2313 / −821），见第二节 |

- 已执行项：T1、A1、T2、A2、A3、A4、A5、A6；未使用 `git add -A` 或 `git add .`；没有 push、reset、clean、rebase、amend，没有改写历史；没有远程仓库。
- 执行前核验：新增行查 Key、Authorization、Bearer、私钥均无命中；46 个构建输入再次与清单比对，46 / 46 一致。
- A1 差异：`VISUAL_SPEC.md` 只带 Glass Lab 那一句，第一批组件随 A2；A2 不放 `b1-*.png`，新增 `docs/design/round-4/visual/.gitignore` 忽略 `renders/b[0-9]-*.png`；已跟踪的 `board-main.png` 随 A1 更新一次（约 2.2 MB）。
- 待确认项：**提交 B**（只改根 `.gitignore`：`/.kiro/settings/` 与未来证据媒体的忽略规则）仍需用户另外确认；本轮不自动提交。复核节列出的待审阅暂存清单（未执行）分四组：清理与证据记录文档、进度及历史评估（`PROJECT_PROGRESS.md`、`GLASS_TECH_EVALUATION.md`）、第一批交付说明、忽略规则（另议）。

### 5.3 约束与证据风险

- **不 reset / rebase / amend**：不做破坏性操作，不重写 `5e3bc82` 这类大混合提交；它已能准确对应 0.1.3，打标签即可。
- **无远程不推送**：没有远程仓库，本轮也未上传任何外部服务。
- 提交时只用明确路径 `git add <路径…>`，提交前看 `git diff --cached --stat`；排除 `.DS_Store`、`.kiro/`、`node_modules/`、项目外备份目录。
- 已跟踪 493 个文件（HEAD）：生产代码与资源 40、构建配置 8、脚本 1、测试 9、当前设计 19、设计历史 19、证据 376（351.8 MB）、文档 18、根配置 3；`.git` 约 270 MB，`git fsck` 通过。
- 证据已在本地 Git 历史；只要不推远程就不会外泄。`.gitignore` 不能排除已跟踪文件，新增忽略规则不等于已移除；将来推远程前必须先审查隐私与历史。`.easignore` 排除 `**/docs/evidence/` 与 `/docs/`，构建上传不含证据和设计稿；证据是否可公开仍需单独判断。

## 六、项目清理记录

`docs/PROJECT_CLEANUP_REPORT.md` 以同一路径承载两份记录：现行 2026-11-03（Round 5）与折叠保留的 2026-10-28 历史原文。两者分类字母含义不同，不能直接套用。

### 6.1 2026-10-28 清理：A/B/C/D 与删除结果

| 分类 | 含义 | 处理 |
|---|---|---|
| A 当前有效 | 根文档、`docs/DESIGN.md` v0.5、设计入口、`docs/design/round-4/` 与生产工程 `health-ai-app/` 全部 | 保留 |
| B 已废弃 | 旧视觉候选、重复文件、旧规范与过程、被取代状态板、未采用产品方案、旧版基线 | **删除 54 个** |
| C 历史验证证据 | `health-ai-app/docs/evidence/`（379 个、351.8 MB）、M0/M1 报告、月白 UI 报告、`docs/ui-implementation/`、营养方法、最终批准参考图 | 保留 |
| D 存疑 | Glass Lab 证据、`SCREEN_SPEC.md`、参考图与分析、旧状态板、根空 `package-lock.json`、存档核对脚本、Finder 缓存等 | 暂不删，写明原因 |

删除结果：

- 删除 **54 个文件（19.05 MB）**；其中 34 个 Git 里也有，**20 个只存在于备份**。分组为 R1 视觉候选 14、R1 重复 1、R1 过程 9、R2 放弃候选 2、R2 旧规范与过程 7、R3 被取代状态板 1、R3 旧规范 3、R3 过期检查 2、product 未采用方案 13、旧版基线 2。全项目文件数 560 → 508；体积 398.9 MB → 379.9 MB（不含 `node_modules`、`.git`，清理后不含报告自身）。
- 生产工程 `health-ai-app/` 445 个文件，每个文件 sha256 清理前后完全相同；未动源码、SQLite、DeepSeek、任务队列、营养逻辑、EAS 配置与证据。
- 移除 8 个空目录；无 `git clean`、无递归删除；两步删除（先核对清单 SHA-256 与备份副本，再单文件删除，最后 `rmdir`）；恢复演练 53 个文件 sha256 全部一致、0 不一致（`.DS_Store` 不还原），临时目录已删。

### 6.2 项目外备份与 SHA-256 校验

| 备份 | 位置（均在仓库外） | 内容 / 校验结论 |
|---|---|---|
| 清理备份 | `/Users/initial512/Desktop/AI健康APP-cleanup-backup-20261028/` | 54 个被删文件原样副本 + 12 个被改写文件的改前版本；2026-10-28 16:50 与 2026-10-29 只读复核均 54 + 12 全部 SHA-256 一致 |
| 证据备份 | `/Users/initial512/Desktop/AI健康APP-evidence-backup-20261028/` | 379 个文件镜像；复核 378 / 379 与原清单一致，唯一差异是备份副本根目录的 `evidence/.DS_Store`；原文“全部 OK”仅指当时记录，未修复或覆盖该备份 |
| 证据复核备份 | `/Users/initial512/Desktop/AI健康APP-evidence-verified-20261029-194917/` | 379 / 379 文件逐个与原件 SHA-256 一致，清单为该目录的 `SHA256SUMS` |

- 原始证据 379 个文件、351,783,669 字节，全部与 2026-10-28 SHA-256 清单一致；376 个已被 Git 跟踪，3 个是忽略的 `.DS_Store`。备份目录不在仓库内，任何 git 操作碰不到；**不要删除、移动或覆盖**；清理备份中有 20 个文件只在那里。
- 三个备份都在同一台机器上，不能防范设备或硬盘故障，原文明确不建议上传外部服务。

### 6.3 现行 2026-11-03（Round 5）状态

- 分类（现行含义）：**A 必须保留 182**、**B 保留精简 58**（主要处理 3 份审计文件）、**C 确定可清理 25**、**D 先确认 876**。
- 唯一实际删除：仓库根 `package-lock.json`（90 字节、Git 跟踪，`packages={}`，根目录无 `package.json`）；project 文件 1,141 / 1,381,763,659 字节 → 1,140 / 1,381,763,053 字节。
- C 类其余 24 个 Finder 缓存保留；全仓 161 个 Finder 缓存未删；未执行 `git clean` 或无差别 `rm -rf`。
- `health-ai-app` 的 package/lock 未改，锁 SHA-256 仍为 `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b`。
- 13 组内容哈希相同的 project 文件全部保留，不因重复哈希直接删证据；审计文件做了精简（如 `FULL_CODE_AUDIT_REPORT.md` 36,829 / 277 行 → 15,288 / 112 行），原始完整跟踪版本可在起始 HEAD 同路径读取。当前 `npm run verify` 371/371 PASS、0 skipped；未构建 APK、未操作设备、未发真实 AI 请求、未推送远程。
- Git 阻断：分支 `ui/orea-redesign`，起始 HEAD `70459f28d2bf318a9b1d7dd07e56960682c84698`；三项 UI 改动仍未提交；当前会话将 `.git` 设为只读，未写索引、未创建提交；独立可回退提交需用户在正常终端完成。

### 6.4 待批准删除候选（D 类）

以下 10 个 APK / 源码快照均原样保留，已只读读取实际身份/哈希；APK 文件名不作为版本或源码证明。桌面 0.2.2 在仓库外，不在清理范围。

| 路径 | 字节 | 跟踪状态 | APK 元数据 / 类型 |
|---|---:|---|---|
| `health-ai-app/AI健康管理-native-test-256fb26b.apk` | 84,156,170 | ignored/untracked | `com.aihealth.mvp.nativeconfigtest 5 0.2.0` |
| `health-ai-app/AI健康管理-0.2.1-preview-2660ebd0.apk` | 84,904,098 | ignored/untracked | `com.aihealth.mvp 6 0.2.1` |
| `health-ai-app/AI健康管理-0.2.0-preview-c532f41c.apk` | 84,106,906 | ignored/untracked | `com.aihealth.mvp 5 0.2.0` |
| `health-ai-app/artifacts/AI健康管理-0.2.3-local-release-9f9c5f0.apk` | 106,648,560 | ignored/untracked | 0.2.3 / 8 |
| `health-ai-app/artifacts/轻食记-0.2.3-splash-cream-test.apk` | 107,421,792 | ignored/untracked | 0.2.3 / 8 |
| `health-ai-app/artifacts/AI健康管理-0.2.3-local-release-1bad492.apk` | 106,648,620 | ignored/untracked | 0.2.3 / 8 |
| `health-ai-app/artifacts/AI健康管理-0.2.3-local-release-5f95f99.apk` | 106,645,492 | ignored/untracked | 0.2.3 / 8 |
| `health-ai-app/artifacts/轻食记-0.2.3-local-release-2f4145f.apk` | 106,652,760 | ignored/untracked | 0.2.3 / 8 |
| `health-ai-app/docs/releases/local023/source-snapshot.tar` | 4,147,200 | tracked | 源码快照 |
| `health-ai-app/docs/releases/splash-cream-023/source-snapshot.tar` | 4,167,680 | ignored/untracked | 源码快照 |

目录级 D 候选（CSV 含逐文件时间、大小、引用与敏感性标记）：`health-ai-app/docs/evidence/` 479 文件 / 444.98 MiB，可能含真实照片、健康数据、设备标识与唯一复现过程；`health-ai-app/docs/releases/` 44 文件 / 9.36 MiB，含当前未提交 Splash 证据；`docs/native-config/`、`docs/integration-021/`；历史设计 screenshots/renders/references、`.screenshots/`、原型 HTML/脚本；generated 约 2.66 GiB 中的旧原生工程、APK/debug 输出与 Gradle 缓存。

处置原则：

- **D 类需用户确认**。批准时须明确“具体路径/目录范围、保留哪个可用 APK/快照、外部备份与恢复方式”；本轮没有预选批准，没有删除。
- 空 crash 日志等“负证据”可能表示当时无崩溃，不能据此判定无用；APK 文件名也不能当作版本证明。
- **归档不等于脱敏**：历史证据可能含私人信息，忽略规则只防常规上传，不能防手工泄露；带隐私证据不得无脱敏公开。清理报告保留原文与历史数据，不为了缩减文档删除真实健康数据或备份线索。

## 七、遗留风险

1. **未批准删除项**：现行 D 类 876 个候选、10 个 APK/源码快照、`docs/evidence/` 479 文件 / 444.98 MiB、generated 约 2.66 GiB 均未获批准；没有明确路径、保留物与外部备份前不得删除。
2. **证据含隐私**：376 个证据文件（351.8 MB）已进入本地 Git 历史，截图/日志可能含设备信息、个人生活内容与健康数据；忽略规则不能移除已跟踪文件，推远程前必须单独审查历史与脱敏。
3. **旧设计/报告过时**：月白报告对应 0.1.3/4；Wave 1 报告对应 0.2.0/5 且未真机验收；Round 4 计划是 2026-10-29 的计划口径。当前 0.2.3/8、SQLite v5、Orea UI、371 项测试与本地 EAS 构建以 `项目进度与交接.md` 为准，不能把本册旧数字当作当前状态。
4. **构建输入与工作区差异**：月白 0.1.3 从**未提交工作区**构建，EAS 记录 `gitCommitHash` 为 `adc39d2`，需用 46 项 SHA 清单固定输入；Splash APK 原始 HEAD 为 `70459f2…` 但工作区未提交，128 个归档输入才代表实际构建；不能仅按 HEAD 或文件名声称 APK 对应某次提交。
5. **真机未测**：Wave 1 的 17 项、HOME_NAV 的 6 组人工验证、PROFILE 的 8 项人工验收与原生编译、Splash 的 7 项冷启动/恢复检查全部未执行；自动化与构建成功不等于设备 PASS。
6. **Git 门禁未完成**：现行清理记录显示三项 UI 改动未提交、`.git` 只读；独立可回退提交仍需用户在正常终端完成，提交 B（忽略规则）也待确认。
7. **依赖与长期门槛**：0.1.3 时期仍有 4 项高危依赖提示；0.2.3 时期为 1 low / 45 moderate / 0 high/critical（omit=dev 13 moderate）；第 3 波营养库许可、第 6 波加密库与 SQLCipher 验证仍是未决门槛。

## 八、口径不一致

以下仅列原文确有冲突处，标注为“原报告口径不一致”，双方说法均保留。

1. **Wave 1 是否包含 v4 迁移**（原报告口径不一致）
   - `ROUND4_IMPLEMENTATION_PLAN.md` §1 与 §4.1 将 v4（新表 `job_cost_consents`、`job_request_attempts`）列为 Wave 1，并注“待验证”。
   - 同文件 §2 波次表却把 Wave 1 的迁移写为“无”。
   - `WAVE1_IMPLEMENTATION_REPORT.md` 称“**没有改结构**：迁移仍是 v1–v3（`migrations.ts` 没动）”，即 v4 实际未落地。

2. **基线测试数量**（原报告口径不一致）
   - 计划 §0 与 W1-00 验收写“`node --test`，8 个文件 106 条”，W1-00 基线为“106 条全过”。
   - 实施报告实测基线为“**121 个测试全过（11 个测试组）**”，最终 162 条。

3. **根 `package-lock.json` 的处置**（同一路径前后口径不一致）
   - 2026-10-28 历史清理报告把根空锁文件列入 D 类：“空的锁文件（Git 已跟踪）……不是我的文件，不动”。
   - 2026-11-03 现行报告将其列为**唯一实际删除**：`/package-lock.json`，90 字节，`packages={}`，根目录没有 `package.json`。

4. **A/B/C/D 分类字母的含义**（同一文件内前后口径不一致）
   - 2026-10-28 历史区：A 当前有效（保留）、B 已废弃（**删除**）、C 历史验证证据（保留）、D 存疑（暂不删）。
   - 2026-11-03 现行区：A 必须保留 182、B 保留精简 58、C 确定可清理 25、D 先确认 876。
   - 原文自己已提示“历史分类字母的含义也与本轮不同，不得直接据此重新执行旧删除或恢复命令”。
