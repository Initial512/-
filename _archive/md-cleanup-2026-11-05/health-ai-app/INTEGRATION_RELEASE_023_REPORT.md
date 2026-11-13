# 0.2.3 集成验证与 APK 发布准备报告

日期：2026-11-03
项目：`/Users/initial512/Desktop/AI健康APP/health-ai-app`
分支：`ui/qingshi-redesign`

## 结论

**发布构建未获准启动。** 0.2.3/8 的配置、自动化测试与 EAS 归档内容检查已完成，但在线 Expo 兼容检查失败，且 npm advisory 检查发现 3 项 high 严重度告警。用户要求只有安全与质量门禁通过后才构建；本轮没有启动 EAS Build，也没有 APK、Build ID、签名或升级安装结果。

## 1. Git 基线与源码对应关系

- Round 3 已有本地提交：`48c0e1394a89e2bed40d3f5b930ce894dfbb0ec7`（`fix: isolate records data lifecycle`）。
- Round 3 的父提交为 `5e4298177de9d6cdbb20d62837e1567b0f8be05d`，Round 1 提交 `45e2d4c7faca53d8c094c3d4add8e60450e50476` 仍保留在提交历史中。
- 当前 HEAD 仍为 Round 3 SHA。0.2.3 版本、UI 行为测试、Jest 配置和仓库根归档规则均为工作区修改，尚未提交；因此没有把工作区快照误称为完整 Git SHA。
- Git 状态仅包含本轮明确涉及的文件：根级 `.easignore`、`package.json`、`package-lock.json`、版本一致性测试、4 个 UI 测试文件及 `jest.config.cjs`；此外有本报告和验收清单两个未跟踪交付文档。没有 APK、用户数据库或私人媒体改动。
- 曾尝试创建独立 Round 4 本地提交，但当前运行环境禁止写入仓库的 `.git/index`（`Operation not permitted`）。未成功暂存、未提交、未推送；现有 Round 3 提交不受影响。

## 2. 版本与 Android 配置

| 项目 | 当前配置 |
|---|---|
| 唯一版本来源 | `package.json` |
| versionName | `0.2.3` |
| versionCode | `8` |
| Android package | `com.aihealth.mvp` |
| Expo SDK | `58.0.0`（安装包版本 Expo `58.0.19`） |
| React Native | `0.88.0` |
| EAS profile | `preview`，internal distribution，APK |

`app.config.cjs` 从 package metadata 写入 Expo version 与 Android versionCode；`src/app/version.ts` 也读取同一来源；一致性测试已更新到 0.2.3/8。Expo public config 实际解析结果为 0.2.3、8、`com.aihealth.mvp`。

包名未改，versionCode 高于 0.2.2/7；本轮没有修改 SQLite schema、SecureStore 格式、EAS 项目 ID 或签名配置。由于没有生成或安装 APK，证书相同、覆盖安装以及本机数据保留仍 **未验证**。

## 3. 组件行为测试

采用 Expo SDK 58 所推荐的 Jest、`jest-expo` 与 React Native Testing Library 渲染方案；测试运行的是 RN 测试渲染器和合成依赖，不是真机。工具选型参考 [Expo 官方 Jest 单元测试文档](https://docs.expo.dev/develop/unit-testing/)。

新增 10 项行为测试，均验证可访问元素、用户事件和调用结果：

- Qingshi 底部导航按钮、选中状态、返回栈 reducer 行为和相机入口回调。
- 饮食日期快速连续选择，最终日期正确提交。
- 饮食列表随父数据新增/删除记录而更新；详情点击传出正确餐食 ID。
- 本地读取失败显示错误与重试入口；重试事件被调用。
- 相机权限已拒绝时不重复请求权限，显示相册回退；相机可关闭。
- 相机权限请求被拒绝后的受限 UI；照片预览取消不会触发识别。
- 相册权限拒绝时不查询照片。
- 五步健康档案选择、年龄/身高/体重、BMI、活动与目标选择、目标预览/确认，并在临时 SQLite 中核实档案和目标已持久化。
- Key 重测取消零请求；确认后只发一个 fake fetch；旧的已授权任务保持暂停，只有第二次确认才调用队列恢复回调。

完整结果：

- `npm run verify`：通过。
- 原有 Node 自动化测试：313/313 PASS，0 skipped。
- 新增 RN 组件测试：10/10 PASS，4 个测试套件，0 skipped。
- 合计：323 项自动化测试通过。
- TypeScript：通过。
- ESLint：通过，无 warning。
- Git diff whitespace check：通过。
- 密钥扫描：546 个项目文本文件，未发现疑似真实 DeepSeek Key。

UI 测试中的 API Key、餐食图片和数据库都是合成样本；fake fetch 不访问真实网络，未发送真实 DeepSeek 请求。组件测试不能证明 Android 系统权限弹窗、原生返回手势、字体缩放或实际相机/相册行为。

**测试栈体积说明：** 直接增加 5 个开发依赖（Jest 30、jest-expo 58、RNTL 14、test-renderer 1、Jest 类型）；当前锁文件由 781 个 package 节点增至 1,371 个，新增 590 个节点。未增加生产依赖，原有共同 package 节点版本与完整性均未变化。该方案是 Expo 官方 RN 渲染测试路径，但传递依赖体积明显，供后续维护决策参考。

## 4. Expo 依赖兼容门禁

先前无网络运行时，`expo install --check` 退回本地 bundled map 并提示结果不可靠。随后联网执行的官方兼容检查退出码为 1，列出：

| 当前 | Expo 当前期望 |
|---|---|
| expo 58.0.19 | ~58.0.22 |
| expo-dev-client 58.0.15 | ~58.0.18 |
| expo-file-system 58.0.11 | ~58.0.13 |
| expo-image-manipulator 58.0.15 | ~58.0.16 |
| expo-sqlite 58.0.14 | ~58.0.15 |
| react-native 0.88.0 | 0.88.1 |
| jest-expo 58.0.12 | ~58.0.13 |

这些发现中，前 6 项来自原有依赖版本；jest-expo 是本轮测试工具新增项。没有擅自升级依赖，以免在构建前引入未验证的原生运行时变化。

## 5. 密钥扫描与 npm advisory

- 工作区密钥扫描：546 个文本文件，PASS。
- 修正后最终 EAS 归档文本扫描：656 个文本文件（扫描器同时检查现有工程范围），PASS。
- 完整 `npm audit`：48 项告警，1 low、44 moderate、3 high、0 critical。
- `npm audit --omit=dev`：16 项，1 low、12 moderate、3 high、0 critical。
- high 项涉及当前依赖图中的 `@expo/cli` / `zod` 和 `node-forge`。锁文件比对显示这些已有 package 节点版本未因本轮测试栈改变。审计告警是依赖 advisory，不等于已经证实应用代码存在可利用漏洞；但它们尚未得到处置，且当前远程检查给出的自动修复建议包含 Expo 主版本降级，不能安全自动应用。

依照构建门禁，本轮不改动这些依赖、不使用 `npm audit fix`，也不启动 APK 构建。

## 6. 官方 EAS 归档检查

使用官方 EAS CLI 的 `build:inspect --platform android --stage archive --profile preview` 检查实际归档目录；此命令只生成本地归档预览，不上传、不触发云构建。官方命令参考 [EAS CLI 文档](https://docs.expo.dev/eas/cli/)。

第一次检查发现 EAS 使用 Git 仓库根目录作为归档根，旧根级 `.easignore` 将 PRD、技术设计、项目进度、`.kiro` 设置以及应用历史设计/构建证据带入归档。该结果不合格。

已修改仓库根 `.easignore`，额外排除仓库与应用内的文档、证据、日志、压缩日志、`.kiro`、截图、临时内容和无用空的根级 package-lock。之后再次运行官方 inspect，实际归档为：

- 路径：`/private/tmp/eas-archive-r4-final`
- 文件：122 个（应用目录 120 个，仓库根控制文件 2 个）
- 大小：4.1 MB
- 首次归档：233 个文件、7.1 MB；修正规则后净减少 111 个文件和约 3 MB。
- 没有 `.git`、node_modules、SQLite/DB、APK/AAB、密钥容器、屏幕录制/截图、私人健康数据、文档/历史证据或 Android `build`/`.gradle` 缓存。
- 保留应用源文件、6 个生产图片资源、NativeConfig 的 3 个 Kotlin 文件、AndroidManifest、Gradle 配置、Expo module config、模块入口和模块 package 配置。
- 原生模块 autolinking 已找到 `@ai-health/native-config@0.1.0`。

这次检查证明最终预览文件集合符合当前规则；云端构建环境仍未运行。

## 7. NativeConfig 与原生自动链接

`expo-modules-autolinking resolve --platform android --json` 和 `verify --platform android --verbose` 均通过，发现 32 个 Expo/RN 依赖模块及本地 `@ai-health/native-config`，输出 `Everything is fine!`。归档中保留 Kotlin 实现与 Expo module config。

原生快照和字体缩放安全门禁没有修改。因未构建或操作设备，NativeConfig 真机快照、Android 字体配置变化后的行为及前后台恢复仍为 **MANUAL_REQUIRED**。

## 8. EAS APK 状态

| 交付字段 | 结果 |
|---|---|
| EAS Build ID | 未生成 |
| 构建时间 | 未生成 |
| APK 路径 | 未生成 |
| APK SHA-256 | 未生成 |
| 实际 APK versionName/versionCode/package | 未生成；配置目标为 0.2.3/8/`com.aihealth.mvp` |
| APK 签名证书 | 未验证 |
| 覆盖安装条件 | 未验证 |
| APK 与完整源码 SHA 的对应证据 | 不存在；EAS Build 未启动 |

原有桌面 0.2.2/versionCode 7 APK仅作为比较基线保留，本轮未覆盖、删除或重建。

## 9. 未验证与阻断事项

1. 联网 Expo 兼容检查未通过，7 个依赖需要按 Expo 当前 SDK 58 期望版本处理并重新验证。
2. 依赖图仍有 3 项 high advisory；需先做有针对性的依赖风险判断。没有执行任何自动修复或主版本降级。
3. APK 的 EAS 云构建、签名证书一致性、覆盖安装、SQLite/SecureStore 数据保留均未验证。
4. 相机、相册原生权限拒绝/取消、系统返回手势、Android 字体缩放、前后台恢复、动画/滚动和布局均需真机检查。
5. 产品当前底部“记录一餐”直接打开相机，没有独立的“拍照来源”选择弹层；本轮测试了相机入口与相机/照片预览取消，不新增 UI。
6. 当前 R4 工作区未提交；仓库 Git 元数据写入受环境权限限制，不能生成 R4 commit SHA。

## 10. 内测条件判断

**尚未达到发放新版 APK 的人工内测条件**：APK 尚未构建，且 Expo 兼容与 high advisory 门禁未通过。本报告对应的人工验收清单已经生成，但必须在依赖门禁处理并成功生成 APK 后执行。

没有运行 EAS Build、没有操作 Android 设备、没有调用真实 DeepSeek、没有修改真实健康数据、没有清除数据、没有更改数据库 schema，也没有推送远程。
