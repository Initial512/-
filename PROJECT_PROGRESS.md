# AI 健康管理 App — 项目进度与交接记录

> **快照日期：2026-10-29（北京时间／新加坡时间，UTC+8）**；0.1.3 真机验收数据来自 2026-10-27  
> **当前 Android 内测版：0.1.3（versionCode 4）**  
> **当前结论：底层与建档核心能力已完成阶段验证；「月白」UI 真机有条件通过，F-01、F-02 两项缺陷仍未修复；食物营养计算 M1-3 尚未开始。Round 4 设计已确认，项目清理已完成，Git 基线已建；剩余 25 屏分 4 批设计，全部已确认（2026-10-29）；Round 4 设计基线已冻结（`docs/design/round-4/DESIGN_FREEZE.md`），React Native 实施计划 v1.0 已确认（`docs/ROUND4_IMPLEMENTATION_PLAN.md`），Wave 1（目标 0.2.0 / versionCode 5）已开工，在本地分支 `round4/wave1` 上进行。**  
> 本文用于项目交接、安排 Codex 开发和 TRAE 验收。**截至本快照的信息不代表后续版本已经发布或修复完成。**

### 0. 2026-10-29 状态一览

| 项 | 状态 |
|---|---|
| Round 4 页面结构（31 屏）与交互 | 已确认并冻结（2026-10-29）。基准 `docs/design/round-4/IA_INTERACTION_SPEC.md` v0.3、`wireframes.html`；冻结说明 `docs/design/round-4/DESIGN_FREEZE.md` |
| 三页月白高保真稿（首页、餐食详情、饮食记录）与视觉统一规范 | 已确认（approved）。`docs/design/round-4/visual/` |
| B1–B4 业务决策、C19 / C20 技术设计同步 | 已同步（`docs/design/round-4/CHANGE_MAP.md` 第 4 节，技术设计 v1.1） |
| 项目清理 | 已完成：删除 54 个废弃文件，备份并演练恢复（`docs/PROJECT_CLEANUP_REPORT.md`） |
| Glass Lab | 用户主动删除独立工程，方案放弃；评估报告与真机数据作为历史资料保留，不再是任何工作的前置条件 |
| Git 基线 | 已建（2026-10-29，用户确认后执行）：标签 `v0.1.3-moonlight` → 5e3bc82（46 / 46 个生产输入与 0.1.3 构建清单一致）；提交 A1 `4e821ab`（文档）+ 标签 `design-round4-approved-2026-10-28`；提交 A2 `3c4c955`（第一批）+ 标签 `design-round4-batch1-approved`。没有推送，没有改写历史；分批稿的 PNG 不进 Git。忽略规则提交 B 仍待确认。见 `docs/GIT_BASELINE_PLAN.md` |
| 真机证据备份 | 已建项目外独立备份 `/Users/initial512/Desktop/AI健康APP-evidence-backup-20261028/`（379 个文件，351.8 MB，sha256 全部校验通过） |
| 剩余页面设计 | 分 4 批。第一批（首次使用 + 我的，7 屏 + 5 个状态）**已确认**（2026-10-29）：`docs/design/round-4/visual/BATCH-1.md`；第二批（M4、M6、M7、H2、C2、R2、R4，7 屏 + 5 个状态）**已确认**（2026-10-29，有条件通过后收尾完成）：`BATCH-2.md`；第三批（D3–D8，6 屏 + 6 个状态）**已确认**（2026-10-29，有条件通过后收尾完成）：`BATCH-3.md`；第四批（T1–T5，5 屏 + 5 个状态）**已确认**（2026-10-29）：`BATCH-4.md`；31 屏统一审计（已确认）：`docs/design/round-4/ROUND4_AUDIT.md` |
| 设计冻结决定 | A1 餐次按用餐时间；A2 体重前 dock 只有拍照和记录；A3 / A4 日报由用户开启并同意费用，生成和通知分开；A8 体重 20–300 kg、1 位小数。已同步 PRD V3.4.1、技术设计 v1.1（§6.1 第 9 条、§6.3、§6.4、§7）、IA v0.3、DESIGN v0.6、VISUAL_SPEC v1.5、审计 v1.1 |
| React Native 实施计划 | v1.0 已确认（2026-10-29）：`docs/ROUND4_IMPLEMENTATION_PLAN.md`（31 屏对应表、7 个波次、第一波 17 项任务、迁移和回滚、测试和 TRAE 清单、风险）；生产代码没改 |
| 0.1.3 缺陷 | F-01（P0）、F-02（P1）：Wave 1 代码已修（W1-01、W1-04，有自动化测试），**待真机复测**；0.1.3 APK 里仍存在 |
| 相册补记时间（第二批设计中发现） | 现在补记把导入时刻存成拍摄时刻（选图时不读 EXIF），和「导入时间不等于拍摄时间」冲突；处理办法已写进技术设计 v1.1 §6.1（三种时间分开 + `time_source`），迁移随 R4 开发再做；代码和数据库未改 |
| M1-3 营养计算 | 仍未开始 |

## 1. 项目定位与既定方案

**产品目标**：面向普通用户的 AI 健康与饮食记录 App。用户拍照后自动识别食物、保留原始照片，逐步完成有来源且标明不确定性的营养估算、每日摄入管理及体重管理。

**技术栈与架构**：

- React Native + Expo SDK 58 + TypeScript；目前 Android 优先，后续考虑 iOS。
- DeepSeek API：用户自备 API Key（BYOK），通过 `expo-secure-store` 保存；手机直接 HTTPS 调用，不采用 App 自建后端。
- SQLite 本地优先：餐食、照片、AI 任务、健康档案与营养计划；照片先落入私有存储，再入队识别。
- 持久任务：幂等、防重复创建、暂时失败重试、重启及恢复前台补做；Android 后台执行属于尽力而为，不保证准时执行。
- 仅使用 Mac mini 开发、Codex 实现、TRAE + ADB 真机测试、Expo EAS **云构建** Android APK；不在 Mac 安装完整 Android Studio、模拟器或 Android SDK 构建链。
- 目前 Android 包名 `com.aihealth.mvp`；EAS 项目 ID `b471d863-d2f8-4935-a344-57b99d0b343c`；保持同一签名，以便覆盖升级。
- 必须遵守：**无可靠营养快照时显示「待估算」，不把未知值当 0，不拿营养目标冒充实际摄入，不用虚构数字填充 UI。**

**已确定的视觉方向**：C「月白」——柔和蓝紫环境光、大留白、食物照片优先、少文字、图标优先、局部磨砂玻璃面板和玻璃圆形按钮；低性能或减少透明效果时有实色降级。用户已确认方向。真机玻璃观感偏弱（约 91% 不透明）；改进在实施时用现有 expo-blur 调整，不引入新的玻璃库。

## 2. 里程碑概况

| 阶段 | 主要交付 | 状态与已知验收 |
|---|---|---|
| PRD / 技术设计 | PRD V3.4、技术设计 V1.1 | 已完成并作为需求基线；2026-10-28 已同步 Round 4 页面结构（V3.3 / v1.0 原文已清理，Git 提交 53b65d3 有存档） |
| M0 | DeepSeek 识别、私有照片、SQLite、SecureStore、队列与失败恢复 | 核心实现与早期 Android APK 真机验证完成；Git 基线 `629a36f`，标签 `m0-baseline-2026-10-27` |
| M1-1 | 首页真实餐食聚合、今日概览与拍照入口 | 自动化 78/78、Doctor 20/20；Android 0.1.1（2）真机执行 9 项均 PASS；断网 T08 未测，阶段有条件通过 |
| M1-2 | 建档、离线目标计算、用户确认、历史版本、28 天复核与首页连接 | 自动化 110/110、Doctor 20/20；Android 0.1.2（3）真机 11/11 已执行通过，12 项覆盖 91.7%；T09 真机未测，阶段有条件通过 |
| 「月白」UI | 首页与识别结果页玻璃视觉、响应式状态、玻璃按钮与降级 | Android **0.1.3（4）**；自动化 121/121、Doctor 20/20；真机 **18 PASS、2 FAIL、6 NOT_TESTED**，有条件通过，**不能标为完整验收** |
| M1-3 | 食物营养数据来源、份量换算、营养快照、估算区间、真实摄入汇总 | **尚未开始 / 尚未交付**，是下一关键业务里程碑 |
| 视觉扩展 | 建档、历史、目标等页面全面适配「月白」 | 未完成；现有建档仍为原界面 |
| 设计 Round 4 | 31 屏页面结构与交互规格、三页月白高保真稿、视觉统一规范 | 结构、三页稿、视觉规范已确认（2026-10-28）；剩余 25 屏分 4 批设计：四批全部已确认（2026-10-29）；尚未实施 |
| 项目清理与备份 | 清理废弃设计与重复文档；证据独立备份 | 已完成（2026-10-28）：删除 54 个文件，两份项目外备份都已校验 |
| Git 基线 | 0.1.3 源码与设计文件纳入版本管理 | 已完成（2026-10-29）：标签 `v0.1.3-moonlight`，提交 A1 / A2 与对应标签；忽略规则（提交 B）待确认 |

## 3. 当前构建和复现信息

**最新测试 APK**：Android 0.1.3（versionCode 4）

- EAS Build ID：`abcef90a-bfd1-46eb-8974-a172086bc6c3`
- 构建详情：<https://expo.dev/accounts/initial512s-team/projects/app/builds/abcef90a-bfd1-46eb-8974-a172086bc6c3>
- APK：<https://expo.dev/artifacts/eas/gjDVXG7qdOdSJ_XiCxMD80deCDBX6yq2cEJ--IEfuMo.apk>
- 内测分发：EAS `preview` / internal APK；从旧版本使用 `adb install -r` 覆盖升级，**不卸载、不清数据**。
- 真机测试：Android 16 / API 36，设备代号 `dali`；此 APK 覆盖 0.1.2（3）安装成功。
- **可复现性（2026-10-28 更新）**：0.1.3 当时由未提交的工作区构建，EAS 记录的提交号是旧基线 adc39d2。用户随后提交了 5e3bc82「R3」；经核对，`moonlight-archive-check.json` 里 46 个生产输入的 SHA-256 与 5e3bc82 中的文件逐个一致，且没有清单之外的新生产输入。因此 **5e3bc82 就是 0.1.3 的源码**。建议打标签固定它（方案见 `docs/GIT_BASELINE_PLAN.md`，未执行）。

前序构建：

- M0：0.0.1（1），EAS Build `82945b38-570a-468a-a466-73a56d9eef77`。
- M1-1：0.1.1（2），已完成真机覆盖升级与功能验收。
- M1-2：0.1.2（3），Build `bcb14e38-cb6c-44b8-9579-da56c49c5558`；源代码提交 `9ec52dd`。

## 4. 最新「月白」UI 真机验收（0.1.3／4）

**报告**：`MOONLIGHT_UI_ANDROID_TEST_REPORT.md`  
**证据**：`health-ai-app/docs/evidence/moonlight-device/`

| 指标 | 实际结果 |
|---|---|
| 用例总数 | 26（P0 12 + P1 14） |
| PASS | **18** |
| FAIL | **2** |
| NOT_TESTED | **6** |
| 已执行通过率 | **90.0%（18/20）** |
| 执行覆盖率 | **76.9%（20/26）** |
| 已执行 P0 通过率 | 8/9（88.9%） |
| 最终验收 | **有条件通过，不是完整通过** |

**已实测通过的重要能力**：旧餐食、照片、Key、营养计划覆盖升级保留；未知摄入「待估算」且目标独立显示；相册选择→预览→保存→识别中→真实识别完成；连续点击防重复；删除二次确认及刷新；玻璃按钮、实时背景模糊、实色降级、深色与 1.3 倍字体、Android Back；未发现明显卡顿或异常发热。

**性能仅为本次设备样本，不能外推全部手机**：115 帧采样中 Janky 5 帧（4.35%），90th 约 8 ms；PSS 约 277 MB；电池约 32.9°C。

### 4.1 两项已发现缺陷（必须修复）

**F-01｜P0｜不可靠图片状态语义错误**

- 现象：DeepSeek 对图片返回 `unreliable_image=true` 且 `food_items=[]` 时，结果页仍显示「食物已识别」，展开来源却说「图片暂不足以支持可靠估算」。
- 正确行为：结果页主状态必须表达「未识别出可靠食物线索／图片无法可靠识别」，不能把技术上的任务 `completed` 当成食物识别成功；不能生成食物营养快照。
- 证据：`32-unreliable-source.png`、`31-unreliable-expanded.*`。
- 复测：真实不可靠图片、正常餐食图、识别中与失败状态；确认完成任务≠可靠识别≠已有营养值。

**F-02｜P1｜字体放大 2 倍时底部导航遮挡内容**

- 现象：首页首屏的底部浮动 dock 遮住「最近一餐／食物已识别」一部分文字；1.3 倍字体正常。
- 正确行为：任何支持字体倍率下内容不应与固定 dock 重叠；考虑动态底部留白、布局避让或在大字体模式调整 dock。
- 证据：`22-home-font2.0.png`。
- 复测：1×、1.3×、2×，长文本、不同窗口高度、深浅主题和最小触控区域。

### 4.2 玻璃质感与设计差距

- **事实**：报告通过源码和同机截图对比确认 `expo-blur` 有实时背景采样；但当前玻璃 `glassTint` 不透明度约 **0.88**，使效果很弱，用户观感接近白色磨砂板。
- 木纹背景样本：实时 Blur 面板 R−B 约 9.4；frost 降级约 4.5；证明存在差异，**不代表有液态玻璃的折射效果**。
- ~~下一步：先对照截图检查 tint、blur 层级、背景图层与边缘高光。用户提供了 GitHub 备选：`kagantemizkan/expo-android-glass-view` 和 `uginy/react-native-liquid-glass`。**仅在独立 Glass Lab 中评估 Expo SDK 58 / RN 0.88 的原生构建、Android 16 真机效果和帧率，不直接替换生产实现。**~~
- ~~采用同一背景、同一照片、相同按钮和面板尺寸对照：①改良现有 `expo-blur`，②原生 Android Glass，③AGSL Liquid Glass；保留无模糊降级与中文无障碍标签。实验性依赖必须检查源代码许可证和维护情况。~~
- **2026-10-28 更新：Glass Lab 方案已放弃，独立工程已由用户本人删除。** 不再研究上面两个候选库，也不引入新的玻璃 UI 库。`GLASS_TECH_EVALUATION.md` 和 `health-ai-app/docs/evidence/glass-lab/` 保留为历史资料。玻璃效果在实施 Round 4 页面时用现有 expo-blur 调整（目标见 `docs/design/round-4/visual/VISUAL_SPEC.md` 第 4 节），以正式页面的真机验收为准。

### 4.3 未执行项及历史遗留

| 优先级 | 项目 | 当前情况及建议 |
|---|---|---|
| P0/P1 | 识别 `failed_final`、恢复/重试和费用确认 | 真机 NOT_TESTED；使用可控测试环境，不能随意改用户 Key、网络或诱导付费调用 |
| P1 | Camera 实际拍照后回传 | 仅授权/取消已验证，尚未实际完成一次拍摄 |
| P1 | TalkBack 真正语音读屏及焦点 | 仅 UI 树检查，未实际走查；重点查展开 sheet 和关闭后焦点 |
| P1 | 识别任务处理中删除与晚到结果防复活 | 真机 NOT_TESTED；可用受控竞态环境补测 |
| P1 | M1-1 T08：断网保存与恢复网络补做 | **仍未测**，不能写 PASS；须获得网络控制许可 |
| P1 | M1-2 T09：28 天计划到期复核 | **仍未真机测**；建议可注入时间的测试构建，不修改日常手机时钟 |
| P2 | 生效计划/健康档案的安全清理能力 | 当前有授权留下的合成档案和两个计划，无 App 内删除入口，不可擅自直改数据库 |
| 发布前 | npm 依赖审计 4 项 high | 需重新核查实际依赖链、修复可行性与剩余风险；**禁止 `npm audit fix --force` 破坏 Expo SDK 58** |

## 5. 当前设备中的测试数据（重要）

- 保留了用户原有 1 条有效餐食、照片、任务和 DeepSeek Key；测试时未输出完整 Key。
- M1-2 授权补测留下**合成健康档案**与两个计划：v1 **2640 kcal**、v2 **2720 kcal**，当前首页显示 v2。**这些不是用户真实的健康目标。**
- 0.1.3 UI 测试新增的 2 条合成餐食已通过 App 正常删除；原始餐食未动。
- 截图与日志可能包含设备信息和个人生活内容：应保存在私有证据目录，勿直接发布或上传到 EAS/Git。（2026-10-28：提交 5e3bc82 已把全部证据放进本地 Git，包括 4 段录屏；仓库没有远程。处理建议见 `docs/GIT_BASELINE_PLAN.md`。证据另有项目外独立备份。）

## 6. 下一步实施计划（按优先顺序）

**当前一步**：Wave 1（W1-00 至 W1-16）代码已完成（本地分支 `round4/wave1`，提交 `12a552c`）：`npm run verify` 162 / 162 通过；`npx expo-doctor` 19 / 20（5 个包补丁版本落后，0.1.3 原有，未升级）。报告和 TRAE 清单：`docs/WAVE1_IMPLEMENTATION_REPORT.md`。EAS 构建和真机验收等用户同意。

**优先 A｜短期缺陷修复与可追溯性**

1. ~~检查并固定「月白」0.1.3 实际源代码的 Git 提交与构建 SHA 清单，保护本地未提交文件。~~ → 2026-10-28：已核对，提交 5e3bc82 即 0.1.3 源码；只差打标签（等用户确认）。
2. 修复 **F-01 状态文案／可靠性映射**和 **F-02 2 倍字体遮挡**，只调整必要的状态映射与 UI 布局，不改变 DeepSeek、SQLite、任务队列和营养公式；补回归测试。验收要点见 `docs/design/round-4/IA_INTERACTION_SPEC.md` §6。
3. Codex `npm run verify`、`npx expo install --check`、`npx expo-doctor` 通过后使用 EAS `preview` 云构建；TRAE 覆盖安装复测上述问题，更新报告。

**优先 B｜Round 4 设计收尾与分批实施**（原「玻璃质感专项」已放弃）

4. ~~独立 Glass Lab 原型对比现有 blur 优化版与两套候选原生方案；须获得 Android 真实截图／短录屏、兼容性与性能证据。~~ → 已放弃。
5. 剩余 25 屏分 4 批设计（计划见 `docs/design/round-4/visual/BATCH-1.md` 第 0 节）：第一批首次使用 + 我的（已确认）→ 第二批个人中心收尾 + 拍照与记录（已确认）→ 第三批餐食操作（已确认）→ 第四批趋势（已确认）。每批确认后再开始下一批。
6. 实施先做不依赖 M1-3 的部分：Key 移到「我的 › AI 与 Key」（连同排队照片费用提示和测试图验证）、记录整页、我的整页、相册补记、体重。趋势入口和体重功能一起上线。

**优先 C｜核心产品能力 M1-3**

7. 依 PRD V3.4 实施有许可与来源的食物营养数据集、食物匹配、照片分量估算、可追溯营养快照（数值＋合理区间）、宏量计算及首页真实摄入聚合。
8. 不可靠图片、无法估算的食物不得虚构值；部分估算必须标记范围和覆盖程度。`needs_confirmation` 的食物暂不计入。先自动化验证，再 EAS 真机验收。

**优先 D｜公开发布门槛**

9. 补测断网恢复、计划 28 天复核、Camera 实拍、失败重试、竞态删除和 TalkBack；处理 4 项高危依赖与安全评估。
10. 在明确数据清理、备份恢复、隐私与营养准确性验收之前，不宣称具备公开发布条件。

## 7. 推荐的 Agent 分工与固定工作流

- **Codex（开发）**：阅读 PRD/设计规范、维护 M0/M1-1/M1-2 回归、修复 F-01/F-02、按已确认的 Round 4 批次实施页面、M1-3 业务开发。保护业务模块与 Git 历史，完成自动化检查与 EAS 构建。
- **TRAE（验收）**：复用已有 ADB 真机环境，使用实际 APK 覆盖升级，记录 PASS/FAIL/NOT_TESTED、脱敏截图、logcat、性能证据，及时更新验收报告，不自行改变网络、系统时间或清空数据。
- **固定流程**：读本文件及相关报告 → 确认 Git 工作区 → 开发和测试 → EAS 云构建 → TRAE Android 真机验证 → 更新证据、风险、版本与本进度文件。

## 8. 依据文件与文档位置

用户 Mac 项目根目录通常为：`/Users/initial512/Desktop/AI健康APP/`；React Native 源码在 `health-ai-app/`。

| 文件（相对上述根目录） | 内容 |
|---|---|
| `AI健康管理App_MVP1.0_完整PRD_v3.4.md` | 产品需求基线（含 Round 4 同步） |
| `AI健康管理App_MVP1.0_技术设计_v1.1.md` | 技术设计基线（已同步 Round 4） |
| `docs/design/round-4/IA_INTERACTION_SPEC.md`、`docs/design/round-4/wireframes.html` | 页面结构与交互基准（31 屏） |
| `docs/DESIGN.md`、`docs/design/round-4/visual/VISUAL_SPEC.md` | C「月白」设计系统 v0.5 与已确认的视觉统一规范 |
| `docs/design/round-4/CHANGE_MAP.md` | Round 4 冲突对照与决策追溯 |
| `docs/M0_REPORT.md` | M0 实现与基线记录 |
| `docs/M1_1_REPORT.md`、`health-ai-app/M1_1_ANDROID_TEST_REPORT.md` | M1-1 交付及真机验收 |
| `docs/M1_2_REPORT.md`、`health-ai-app/M1_2_ANDROID_TEST_REPORT.md` | M1-2 实现及更新后的真机验收 |
| `health-ai-app/docs/nutrition-method.md` | `mifflin-pal-amdr-v1` 公式、来源及边界 |
| `docs/MOONLIGHT_UI_REPORT.md` | 0.1.3 UI 交付、构建及 Git 注意事项 |
| `docs/MOONLIGHT_UI_ANDROID_TEST_REPORT.md` | **最新 0.1.3 真机验收结果、F-01/F-02、性能与证据索引** |
| `health-ai-app/docs/evidence/moonlight-device/` | 本次 Android 真机截图、日志和测试证据 |
| `GLASS_TECH_EVALUATION.md`、`health-ai-app/docs/evidence/glass-lab/` | 玻璃专项评估与 Glass Lab 真机数据。方案已放弃，只作历史资料 |
| `docs/design/README.md`、`README.md` | 设计入口、项目入口 |
| `docs/design/round-4/visual/BATCH-1.md` | Round 4 第一批高保真稿说明与分批计划（已确认） |
| `docs/design/round-4/visual/BATCH-2.md` | Round 4 第二批高保真稿说明（已确认） |
| `docs/design/round-4/visual/BATCH-3.md` | Round 4 第三批高保真稿说明（已确认） |
| `docs/design/round-4/visual/BATCH-4.md` | Round 4 第四批高保真稿说明（已确认） |
| `docs/design/round-4/ROUND4_AUDIT.md` | Round 4 全部 31 个画面的统一审计（已确认） |
| `docs/design/round-4/DESIGN_FREEZE.md` | **Round 4 设计基线冻结说明**：31 屏导航、规范源文件、功能现状、上线条件、禁止项、无障碍、变更流程 |
| `docs/ROUND4_IMPLEMENTATION_PLAN.md` | **React Native 实施计划**（v1.0 已确认） |
| `docs/WAVE1_IMPLEMENTATION_REPORT.md` | **Wave 1 实施报告**（0.2.0 / 5，待真机验收）与 TRAE 清单 |
| `docs/GIT_BASELINE_PLAN.md` | Git 基线审计、提交分组与标签建议（待确认，未执行） |
| `docs/PROJECT_CLEANUP_REPORT.md` | 2026-10-28 文件清理记录与备份位置 |
| `/Users/initial512/Desktop/AI健康APP-cleanup-backup-20261028/` | 清理前备份（项目外，20 个文件只在这里），不要删除、移动或覆盖 |
| `/Users/initial512/Desktop/AI健康APP-evidence-backup-20261028/` | 真机证据独立备份（项目外，带 SHA256SUMS），不要删除、移动或覆盖 |

> **维护约定**：每次正式变更至少更新快照日期、最新 APK/Build ID/源码提交、自动化与真机结果、未关闭缺陷、未测项及下一步优先级。任何未实际执行的验收必须写 `NOT_TESTED`，不得用开发侧测试替代。
