# AI 健康管理 App — 项目进度与交接记录

> **快照日期：2026-10-27（北京时间／新加坡时间，UTC+8）；设计与文档部分更新至 2026-10-28**  
> **当前 Android 内测版：0.1.3（versionCode 4）**  
> **当前结论：底层与建档核心能力已完成阶段验证；「月白」UI 真机有条件通过，存在 2 项需修复缺陷；食物营养计算闭环 M1-3 尚未实施。**  
> 本文用于项目交接、安排 Codex 开发和 TRAE 验收。**截至本快照的信息不代表后续版本已经发布或修复完成。**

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

**已确定的视觉方向**：C「月白」——柔和蓝紫环境光、大留白、食物照片优先、少文字、图标优先、局部磨砂玻璃面板和玻璃圆形按钮；低性能或减少透明效果时有实色降级。用户已确认方向，但真机玻璃观感仍不足，需技术改进。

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
| 设计 Round 4 | 31 屏页面结构与交互规格、三页月白高保真稿、视觉统一规范 | 已确认（2026-10-28）；尚未实施，实施顺序见 `docs/design/round-4/IA_INTERACTION_SPEC.md` §8 |

## 3. 当前构建和复现信息

**最新测试 APK**：Android 0.1.3（versionCode 4）

- EAS Build ID：`abcef90a-bfd1-46eb-8974-a172086bc6c3`
- 构建详情：<https://expo.dev/accounts/initial512s-team/projects/app/builds/abcef90a-bfd1-46eb-8974-a172086bc6c3>
- APK：<https://expo.dev/artifacts/eas/gjDVXG7qdOdSJ_XiCxMD80deCDBX6yq2cEJ--IEfuMo.apk>
- 内测分发：EAS `preview` / internal APK；从旧版本使用 `adb install -r` 覆盖升级，**不卸载、不清数据**。
- 真机测试：Android 16 / API 36，设备代号 `dali`；此 APK 覆盖 0.1.2（3）安装成功。
- **可复现性待办**：`MOONLIGHT_UI_REPORT.md` 记录此次构建来自当时**尚未提交的生产工作区**；云端 Git SHA 仅指向旧基线，不能单独证明新版 UI 源码。应先检查 Git 现状，审查并提交正确的 UI 文件与设计规范，保留 46 项生产输入的 SHA-256 清单，避免将本地用户证据或密钥提交。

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
- 下一步：先对照截图检查 tint、blur 层级、背景图层与边缘高光。用户提供了 GitHub 备选：`kagantemizkan/expo-android-glass-view` 和 `uginy/react-native-liquid-glass`。**仅在独立 Glass Lab 中评估 Expo SDK 58 / RN 0.88 的原生构建、Android 16 真机效果和帧率，不直接替换生产实现。**
- 采用同一背景、同一照片、相同按钮和面板尺寸对照：①改良现有 `expo-blur`，②原生 Android Glass，③AGSL Liquid Glass；保留无模糊降级与中文无障碍标签。实验性依赖必须检查源代码许可证和维护情况。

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
- 截图与日志可能包含设备信息和个人生活内容：应保存在私有证据目录，勿直接发布或上传到 EAS/Git。

## 6. 下一步实施计划（按优先顺序）

**优先 A｜短期缺陷修复与可追溯性**

1. 检查并固定「月白」0.1.3 实际源代码的 Git 提交与构建 SHA 清单，保护本地未提交文件。
2. 修复 **F-01 状态文案／可靠性映射**和 **F-02 2 倍字体遮挡**，只调整必要的状态映射与 UI 布局，不改变 DeepSeek、SQLite、任务队列和营养公式；补回归测试。
3. Codex `npm run verify`、`npx expo install --check`、`npx expo-doctor` 通过后使用 EAS `preview` 云构建；TRAE 覆盖安装复测上述问题，更新报告。

**优先 B｜玻璃质感专项**

4. 独立 Glass Lab 原型对比现有 blur 优化版与两套候选原生方案；须获得 Android 真实截图／短录屏、兼容性与性能证据。
5. 用户确认效果后再合并选定实现；不因视觉项目而升级整个生产技术栈，也不把 Web CSS 直接移植到 RN。

**优先 C｜核心产品能力 M1-3**

6. 依 PRD V3.4 实施有许可与来源的食物营养数据集、食物匹配、照片分量估算、可追溯营养快照（数值＋合理区间）、宏量计算及首页真实摄入聚合。
7. 不可靠图片、无法估算的食物不得虚构值；部分估算必须标记范围和覆盖程度。先自动化验证，再 EAS 真机验收。

**优先 D｜公开发布门槛**

8. 补测断网恢复、计划 28 天复核、Camera 实拍、失败重试、竞态删除和 TalkBack；处理 4 项高危依赖与安全评估。
9. 在明确数据清理、备份恢复、隐私与营养准确性验收之前，不宣称具备公开发布条件。

## 7. 推荐的 Agent 分工与固定工作流

- **Codex（开发）**：阅读 PRD/设计规范、维护 M0/M1-1/M1-2 回归、修复 F-01/F-02、独立 Glass Lab 评估、M1-3 业务开发。保护业务模块与 Git 历史，完成自动化检查与 EAS 构建。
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
| `GLASS_TECH_EVALUATION.md`、`health-ai-app/docs/evidence/glass-lab/` | 玻璃专项评估；Glass Lab 真机原始数据（截图、录屏、帧率、内存）还没有并入评估结论 |
| `docs/design/README.md`、`README.md` | 设计入口、项目入口 |
| `docs/PROJECT_CLEANUP_REPORT.md` | 2026-10-28 文件清理记录与备份位置 |

> **维护约定**：每次正式变更至少更新快照日期、最新 APK/Build ID/源码提交、自动化与真机结果、未关闭缺陷、未测项及下一步优先级。任何未实际执行的验收必须写 `NOT_TESTED`，不得用开发侧测试替代。
