# 「月白」玻璃材质专项技术验证

> **历史资料（2026-10-28）：Glass Lab 方案已放弃，独立工程已由用户本人删除。** 不再研究下文的候选库 B、C，也不引入新的玻璃 UI 库。本报告和 `health-ai-app/docs/evidence/glass-lab/` 里的真机数据只作参考保留。生产 App 的玻璃效果在实施时用现有 expo-blur 调整，以正式页面的真机验收为准；Glass Lab 真机测试不再是任何设计或开发的前置条件。下文提到的 Lab 目录已不存在。

日期：2026-10-27　状态：**源码 / 构建阶段完成；真机对比待 TRAE 实测**  
生产工程未改动（Expo 58.0.19 / RN 0.88.0 / Android 0.1.3（4））。

## 1. 结论（当前阶段）

| 方案                                       | 许可证                          | EAS 构建 | 源码判断                     | 真机       | 当前建议             |
| ---------------------------------------- | ---------------------------- | ------ | ------------------------ | -------- | ---------------- |
| A0 现状 expo-blur                          | MIT                          | 生产已用   | 模糊半径≈9，叠加≈91% 白 → 磨砂白板   | 已有截图（偏弱） | 基线               |
| A1 优化 expo-blur                          | MIT                          | ✅ 通过   | 只改参数与层，无新依赖              | 待测       | **首选候选**（风险最低）   |
| B expo-android-glass-view 1.0.2          | Apache-2.0（含 Apache/MIT 第三方） | ✅ 通过   | 真实 GPU 折射 + 模糊 + 高光，实时采样 | 待测       | **视觉候选**，需测性能/兼容 |
| C @uginy/react-native-liquid-glass 1.2.6 | MIT                          | ✅ 通过   | 只截一次静态位图，<API33 什么都不画    | 待测       | **不推荐生产**        |

未出具任何真机 PASS。按要求，在真机证明「明显改善且无严重回归」之前，**不提出正式集成方案**。

## 2. 现状问题定位

源码：`/Users/initial512/Desktop/AI健康APP/health-ai-app/src/ui/moonlight/Glass.tsx`、`theme.tsx`。  
截图：`health-ai-app/docs/evidence/moonlight-device/04-result-blur.png`、`02-moonlight-home.png`（设备 25060RK16C，Android 16 / API 36）。

| # | 问题       | 源码证据                                                                                 | 截图表现             |
| - | -------- | ------------------------------------------------------------------------------------ | ---------------- |
| 1 | 模糊太弱     | `intensity={36} blurReductionFactor={4}` → Android 实际半径 36/4≈9                       | 照片边缘仍清楚，像半透明白片   |
| 2 | 叠加过白     | expo-blur `tint="light"` 自带白色层，再叠 `colors.tint = rgba(244,246,251,0.88)`；合计约 91% 不透明 | 结果面板几乎纯白，看不出背后寿司 |
| 3 | 按钮不是实时玻璃 | `GlassIconButton` 固定 `live={false}` → 不建 BlurView，只有 0.88 tint                       | 返回/更多按钮是平的灰白圆    |
| 4 | 没有边缘高光   | 仅 `borderWidth:1` + `edge rgba(255,255,255,0.9)`，四边同色                                | 无受光边，缺立体感        |
| 5 | 无折射      | expo-blur 只做高斯模糊                                                                     | 无「玻璃」边缘弯折        |
| 6 | 照片顶部遮罩   | 安全区用 `colors.surface` 实色条                                                            | 状态栏下有白条断层        |

问题 1+2 是主因；3、4 让按钮和卡片更「塑料」。TRAE 报告的像素数据也支持：模糊 vs frost 的 R−B 偏移只有 9.4 vs 4.5。

## 3. 候选库源码审查

### B. kagantemizkan/expo-android-glass-view 1.0.2

- 许可证：Apache-2.0。内含 Kyant0/AndroidLiquidGlass（Apache-2.0）与 QWEA0/Liquid-Glass-Android 捕获代码（MIT），见包内 `THIRD_PARTY_NOTICES.md`。无 GPL/AGPL。
- 原理：Jetpack Compose + `RenderNode` 捕获背后 View → `RenderEffect` 模糊（API 31+）→ AGSL 折射（API 33+）→ 高光/阴影。实时采样，背景变化会重捕。
- 分级：API 33+ 全效果；API 31–32 只有模糊；≤30 用 `fallbackColor` 实色。
- Gradle：`compose true`，强制 `androidx.compose.foundation/ui-android:1.10.6`；用 `expo-module-gradle-plugin`。
- 兼容性：README 写明「Built against Expo SDK 57 / RN 0.86」，**未声明支持 SDK 58**。
  - 实测：SDK 58 / RN 0.88 下 EAS 构建通过，该模块编译无警告。
  - APK 里 Compose 最终解析为 1.10.6（expo-modules-core 自带 1.7.6 被抬高）。生产工程集成会同样抬高 Compose，需回归。
- 1.0.1 有菜单崩溃（`Only CornerBasedShape is supported in lens effects`），1.0.2 已修。我们只用 `AndroidGlassView`，不用菜单。
- 限制：玻璃不显示其后方的其他玻璃；含玻璃的分支在背景中后绘制，层级可能与屏幕不同。底部 dock 内嵌按钮需真机确认。
- GitHub 开放 issue：0（2026-10-27 查看）。
- 作者实测（README）：Helio G99 / Android 16，17 个玻璃约 70 fps，静止时 0 帧。需我们自己复核。

### C. uginy/react-native-liquid-glass 1.2.6

- 许可证：MIT。无 GPL/AGPL。
- 原理（`LiquidGlassView.kt` 实读）：
  - `findBackgroundInTree` 只挑**面积最大的一个 ImageView**（否则最大有背景色的 View）。
  - `bgView.draw(canvas)` 截**一次**静态位图，所有实例共享；之后滚动只改偏移。
  - 模糊、折射、菲涅尔都在一个 AGSL 着色器里做（逐像素多次采样）。
- 风险：
  - 月白场景里全屏背景图最大 → **餐食照片和卡片下的内容不会进玻璃**；照片换了也不重捕。
  - API < 33：`onDraw` 什么都不画，库不提供降级，需自行判断。
  - `shadowOpacity` 原生端是空实现。
  - `Bitmap` 按背景 View 全尺寸 ARGB_8888 分配（1080×2400≈10 MB），常驻到最后一个实例卸载。
  - 用的旧式 `ExpoModulesCorePlugin.gradle` 写法（`applyKotlinExpoModulesCorePlugin` 等），SDK 58 仍可用，构建通过。
- GitHub 开放 issue：0。
- 判断：「实时折射」只针对静态快照，不符合本 App 照片页。即使真机好看，也不建议进生产。

## 4. Glass Lab 测试工程

- 目录：`/Users/initial512/Desktop/AI健康APP-GlassLab`（生产仓库外，本地独立 git）
- 包名：`com.aihealth.glasslab`，名称「Glass Lab」，可与正式 App 并存，不覆盖。
- 版本：expo 58.0.19、RN 0.88.0、expo-blur ~58.0.5（与生产一致）。
- 无网络权限请求、无 Key、无健康数据、无 SQLite。
- 场景：同一张 `moonlight-background.png`、同一张 1920² 餐食照片（占屏高 76%，与生产相同）、同一配色。
- 组件尺寸：结果卡 150 高 / 圆角 28；按钮 56 与 80；底部 dock 96 高 / 圆角 40。
- 控件：
  - 方案 A0 / A1 / B / C 切换。
  - 强度 1/2/3（A1 = r16·tint .55、r24·tint .42、r32·tint .30）。
  - 「照片」开关、「背景移动」（照片与条纹平移，检验是否实时采样）、「压力 12 块」。
  - 条纹带：检验模糊半径与边缘折射。
  - 顶部显示 API 级别与 JS 帧率。
- A1 改法：半径提到 16–32；`tint="default"` 去掉 expo-blur 自带白层；自有 tint 降到 0.30–0.55；按钮也用实时模糊；上/左 1.5px 白色高光边 + 下边 10% 深色边。

### EAS 构建记录

| 项目         | 结果                                                                                                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 构建         | [c6b0e2a9](https://expo.dev/accounts/initial512s-team/projects/glass-lab/builds/c6b0e2a9-a7d4-4838-9dfd-84562c911a0a)，profile `lab`，APK                                          |
| 第一次提交      | 失败：上传 tarball 时网络 `write EPIPE`（非构建问题），重试成功                                                                                                                                      |
| Gradle     | `BUILD SUCCESSFUL in 8m 17s`，395 个任务；Kotlin 插件 2.2.10                                                                                                                            |
| 两个候选库警告    | 0（警告都来自 expo / safe-area-context 自身的弃用 API）                                                                                                                                      |
| Compose    | 解析为 1.10.6                                                                                                                                                                       |
| APK        | [下载](https://expo.dev/artifacts/eas/2u1b3gWZCd8lK8REdZ7BB-gXikgh1-9o3eNqOyYP5wk.apk)，71,289,119 bytes，SHA-256 `2db6bb0b03b3927d174a407d601a280ca059538a3e395bcb65223da3dda2ff3a` |
| TypeScript | `tsc --noEmit` 通过；`expo install --check` 依赖一致                                                                                                                                    |

## 5. 真机测试单（交 TRAE）

设备：优先同一台 25060RK16C / Android 16；如有 Android 12 设备，补测降级。  
安装：`adb install glasslab.apk`（新包名，不动正式 App 及其数据）。截图请关闭「UU 远程」悬浮窗。

每个方案 A0 / A1(三档) / B(三档) / C(三档)：

| #  | 项目    | 方法                                                          | 记录                        |
| -- | ----- | ----------------------------------------------------------- | ------------------------- |
| V1 | 照片页截图 | 「照片」开，静止                                                    | PNG，同一位置                  |
| V2 | 首页截图  | 「照片」关                                                       | PNG                       |
| V3 | 实时采样  | 开「背景移动」录屏 10 s                                              | 玻璃内画面是否跟着动（C 预计不动）        |
| V4 | 文字可读性 | 卡片「小字 Aa 0123」                                              | 主观 + 取样对比度 ≥ 4.5:1        |
| V5 | 边缘与折射 | 条纹带经过卡片边缘                                                   | 有/无弯折、高光                  |
| P1 | 滚动帧率  | 滚动 10 s 后 `adb shell dumpsys gfxinfo com.aihealth.glasslab` | Janky frames %、P90/P99 帧时 |
| P2 | 压力    | 开「压力 12 块」+「背景移动」，同上                                        | 同上                        |
| P3 | 内存    | `adb shell dumpsys meminfo com.aihealth.glasslab`           | TOTAL PSS、Graphics        |
| P4 | 冷启动   | `am start -W` 3 次                                           | TotalTime                 |
| R1 | 稳定性   | 各方案来回切换 30 次、切后台再回                                          | 崩溃 / 黑块 / 闪烁，附 logcat     |
| R2 | 深色模式  | 系统切深色                                                       | 是否异常                      |
| R3 | 降级    | Android 12 机（如有）；或开发者选项「停用窗口模糊」                             | 是否有实色兜底                   |

每项写 PASS / FAIL / NOT_TESTED，不把未测写成通过。证据放 `health-ai-app/docs/evidence/glass-lab/`。

## 6. 决策规则

真机数据回来后按此判定：

1. A1 在 V1/V4 明显好于 A0，P1 无退化 → 推荐 A1，只改 `Glass.tsx` 参数与层，零新依赖。
2. B 视觉明显优于 A1，且 P1/P2 Janky ≤ A0 + 5 个百分点、R1 无崩溃、R3 有兜底 → 推荐 B（API 33+）+ A1（API 31–32）+ 实色（≤30）三档。需另做：Compose 1.10.6 全量回归、TalkBack 回归、锁定 1.0.2 版本。
3. C：除非作者改为实时捕获，否则不进入候选。
4. 都不达标 → 保持现状，转设计侧调色。

## 7. 失败与未完成记录

- EAS 首次上传 `write EPIPE`，重试成功。
- 本机无 adb / 无 Android 设备，**所有真机视觉、录屏、性能数据均未获取**。
- 两个库 README 的性能数据是作者自测，未独立复核。
- 未在生产工程验证 Compose 1.10.6 抬高的影响。
