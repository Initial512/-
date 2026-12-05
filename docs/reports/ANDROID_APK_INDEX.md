# Android APK 产物索引

更新日期为 2026-12-05（Asia/Shanghai）。最新归档内部 APK 为 `0.4.10 / vc73`，静态核验通过，K60 验收待补。 [vc73 构建与验签](ANDROID_RELEASE_HISTORY.md#vc73-build-and-signature)


## 当前包名的最新内部 APK

| 版本 | APK | 包名 / ABI | 大小 | SHA-256 | 静态状态 | 设备状态 |
|---|---|---|---:|---|---|---|
| 0.4.10 / 73 | [qingshiji-0.4.10-vc73-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.10-vc73-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 37,759,119 | `ce183c41f2db749219211b7c109af2a807143acf6b8371d55845fb593d4d56f9` | `hosted-internal`，原发行签名，ZIP 和 16 KiB 对齐通过。构建提交 `f3cd785` 已归档，父提交 `3b74140` | K60 验收待补 |
| 0.4.8 / 69 | [qingshiji-0.4.8-vc69-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.8-vc69-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,549,622 | `994e5f417883278a64eee883cb5d4c969f652ee214175d1d0a00a9492a1229d7` | PASS，`hosted-internal`，`3105d30`，原发行签名、R8 映射 | K60 覆盖、原账号、旧餐及原图抽样、合成账号注销与冷启动通过 |
| 0.4.7 / 68 | [qingshiji-0.4.7-vc68-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.7-vc68-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,549,450 | `859f827967a35944a6b6544b3ea351fba87775206b5f92e197dc87760a3bb24c` | PASS，`hosted-internal`，`2b6ab65`，原发行签名、R8 映射 | K60 测试用户新注册首次单步弹窗和取消通过，已由 vc69 接替 |
| 0.4.6 / 67 | [qingshiji-0.4.6-vc67-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.6-vc67-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,549,766 | `b247e3ef71cae1db096d0ac914163d049a76bb35747484e7947a06d413a7a586` | PASS，`hosted-internal`，`bb09265`，原发行签名、R8 映射 | K60 覆盖、冷启动、原账号、R8 页面及旧数据抽样通过 |
| 0.4.5 / 66 | [qingshiji-0.4.5-vc66-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.5-vc66-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,513,074 | `f189de5c52d5b2e1dbb3e0ddd815558d783b3c49f6427b713c5bccc559527b4f` | PASS，`hosted-internal`，`c880e99`，原发行签名 | 曾覆盖 K60，餐食识别与结果页当时存在验收问题 |
| 0.4.4 / 65 | [qingshiji-0.4.4-vc65-bootstrap-merge.apk](../../health-ai-app/artifacts/qingshiji-0.4.4-vc65-bootstrap-merge.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,570,617 | `029ace25dad6a471bd900f1c2d028117c739b43904dfa0f59f36a3807fdc9a4e` | PASS，`hosted-internal`，`870e758`，原发行签名 | K60 覆盖成功，快照及推拉完成，待处理 7 → 0，1 条档案冲突归档 |
| 0.4.4 / 64 | [qingshiji-0.4.4-vc64-bootstrap-constraint.apk](../../health-ai-app/artifacts/qingshiji-0.4.4-vc64-bootstrap-constraint.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,566,521 | `af7fe6fac880b3070224377f858827675a64ba4f189e546a5393083d0154a33c` | PASS，`hosted-internal`，`5c9cdc7`，原发行签名 | K60 同版诊断确认 `nutrition_plans.version`，已由 vc65 接替 |
| 0.4.4 / 64 | [qingshiji-0.4.4-vc64-sync-diagnostic.apk](../../health-ai-app/artifacts/qingshiji-0.4.4-vc64-sync-diagnostic.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,566,521 | `15b0f4cfd8145442b3c4ec8f242eccdf4f0a44d1f7e5d25e31d0b69103c33d31` | PASS，`hosted-internal`，`784ce4c`，原发行签名，一次性本地诊断 | K60 覆盖成功，原会话和数据目录保留，已采集一次同步失败摘要 |
| 0.4.4 / 63 | [qingshiji-0.4.4-vc63-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.4-vc63-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 33,554,233 | `8de76155fc819b9581d03f4b75e03986a5a5e91a273fde55c012504eba6bc37c` | PASS，`hosted-internal`，`a19bde3`，原发行签名 | K60 机主覆盖、冷启动与本机历史抽样通过。香港兼容升级及合成账号验收已完成 |
| 0.4.3 / 61 | [qingshiji-0.4.3-vc61-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.3-vc61-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 34,611,001 | `d62ec50ea997da28e89780f1011def0249840e4f2ef7cbb9ff79f4887529f3c0` | PASS，`hosted-internal`，`7abd0dd`，原发行签名 | K60 已覆盖，合成账号与照片备份核验通过，机主旧餐食差异见验收记录 |
| 0.4.1 / 55 | [qingshiji-0.4.1-vc55-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.1-vc55-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 35,917,316 | `5dd1745aed52e79f8da289354cdab7c602a4e2d941044b3d7699d5945c5ff2df` | PASS，`hosted-internal`，`47b9f5a`，原发行签名 | K60 覆盖安装，专用账号通过，机主线上待验 |
| 0.4.1 / 54 | [qingshiji-0.4.1-vc54-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.1-vc54-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 35,917,564 | `aef2d89f5df862a7f9706226b4d962457a766763439dac69255911ec162d4007` | PASS，`hosted-internal`，`503e45f`，原发行签名 | K60 覆盖安装，专用账号通过，已由 vc55 接替 |
| 0.4.1 / 53 | [qingshiji-0.4.1-vc53-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.1-vc53-hosted-internal.apk) | `com.aihealth.mvp` / `arm64-v8a` | 35,910,124 | `76348c5ab65744471f97b10ace228560bbba2e00a9ea0a7139e4a0eb1deeff77` | PASS，`hosted-internal`，`ac48720`，原发行签名 | K60 覆盖安装，部分通过，详见设备记录 |
| 0.4.1 / 52 | `qingshiji-0.4.1-vc52-hosted-internal.apk`（原链接失效：`../../health-ai-app/artifacts/qingshiji-0.4.1-vc52-hosted-internal.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 35,908,960 | `f2142e7def1fa4de3ecb5beaeb2d9e851e4783e4c39a9202fb0d527fc18c4dac` | PASS，`hosted-internal`，`98dbf8c`，发行签名匹配 0.4.0 | K60 覆盖安装，部分通过，详见设备记录 |
| 0.4.0 / 51 | `qingshiji-0.4.0-vc51-hosted-internal.apk`（原链接失效：`../../health-ai-app/artifacts/qingshiji-0.4.0-vc51-hosted-internal.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 35,895,196 | `37a49d9d6b9716a2592d6c2a6723b7c15e9218e52588d95ff96a1bbdda66763a` | PASS；`hosted-internal`；功能构建基线 `7e3c1ab` | 已覆盖安装，冷启动及登录 UI 通过；专用账号同步、离线恢复和真实 AI 闭环待最终验收 |
| 0.3.27 / 43 | `轻食记-0.3.27-vc43-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.27-vc43-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,649,638 | `de851ee447c87c7f59dfd236e15e40c5fd05f3c357acc44dda542210ee92b261` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收 AI 按钮的小动作、AI 的角色语气和对话面板的高度上限 |
| 0.3.26 / 42 | `轻食记-0.3.26-vc42-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.26-vc42-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,640,282 | `972b65d07adb5edf8859f69850ee8fef03e393eb10bc016b54f43124b0edf2c0` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收详情下的底栏与搜索框光晕两处修复 |
| 0.3.25 / 41 | `轻食记-0.3.25-vc41-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.25-vc41-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,640,030 | `9a64535912168915872401b2897aab01467f7bfadc9e130ac80de63787fc29d5` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收食谱卡片与详情之间的转场 |
| 0.3.24 / 40 | `轻食记-0.3.24-vc40-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.24-vc40-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,635,802 | `17f976aae83673f5244d29be4c7ca298f2e6c699f3dc84a731232e5d890ac0b6` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收上滑闪屏与 AI 按钮展开的修复 |
| 0.3.23 / 39 | `轻食记-0.3.23-vc39-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.23-vc39-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,634,894 | `ae2ef993d07dfc7411eb3039cfa6527f45469f350aa38cc119058b66e5069231` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收食谱页动效、底部 AI 输入框、紧凑顶栏和降低后的底栏 |
| 0.3.22 / 38 | `轻食记-0.3.22-vc38-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.22-vc38-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,626,434 | `0ed7cefb12eb0ef3158cf1341b3d7e9a3899fb173221a1828ec4196cb0d8cfd0` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收底栏滑块/识别点阵手感 |
| 0.3.21 / 37 | `轻食记-0.3.21-vc37-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.21-vc37-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,666,938 | `c21d2c9263a4c3efe8c7b75e4bbdb6fad974c831cd85440a3782020035c9517d` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收食谱修复/冷启动/真实 AI |
| 0.3.20 / 36 | `轻食记-0.3.20-vc36-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.20-vc36-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,640,678 | `6ca01ce30eacd2833b2f9560ea7d7a0351265fdbed82cdac8cd2524713d5600b` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收覆盖升级/AI 按钮/真实 AI |
| 0.3.19 / 35 | `轻食记-0.3.19-vc35-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.19-vc35-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 60,597,886 | `342a8294f4bec0df7b1f7513d194d8af3af9d7942b582250d68029dbeeb95574` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收覆盖升级/食谱页/真实 AI |
| 0.3.18 / 34 | `轻食记-0.3.18-vc34-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.18-vc34-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 35,457,736 | `2a122a75a5d2e52b855167dddeccfb1a97610fbf8041424db8535a2bf029b7c7` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收覆盖升级/真实 AI/UI |
| 0.3.17 / 33 | `轻食记-0.3.17-vc33-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.17-vc33-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 35,467,296 | `173b6a79c216d9e55d46f01f358650595cd5c5f3612830a09432d0cf5e2c6580` | PASS；`singleRequest=false`；签名与历史正式包一致 | 未安装，未验收覆盖升级/真实 AI/UI |
| 0.3.16 / 32 | `轻食记-0.3.16-vc32-release-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.16-vc32-release-arm64.apk`） | `com.aihealth.mvp` / `arm64-v8a` | 35,465,492 | `1fcb46aa46b60584f63a69d0ea1ba57ac84753c6f62d810ee30e8885c5c5915c` | PASS；`singleRequest=false` | 未安装；未验收覆盖升级 |

0.3.27、0.3.26、0.3.25、0.3.24、0.3.23、0.3.22、0.3.21、0.3.20、0.3.19、0.3.18 与 0.3.17 的构建报告见 [0.3.27](ANDROID_RELEASE_HISTORY.md#report-release0327productionbuild)、[0.3.26](ANDROID_RELEASE_HISTORY.md#report-release0326productionbuild)、[0.3.25](ANDROID_RELEASE_HISTORY.md#report-release0325productionbuild)、[0.3.24](ANDROID_RELEASE_HISTORY.md#report-release0324productionbuild)、[0.3.23](ANDROID_RELEASE_HISTORY.md#report-release0323productionbuild)、[0.3.22](ANDROID_RELEASE_HISTORY.md#report-release0322productionbuild)、[0.3.21](ANDROID_RELEASE_HISTORY.md#report-release0321productionbuild)、[0.3.20](ANDROID_RELEASE_HISTORY.md#report-release0320productionbuild)、[0.3.19](ANDROID_RELEASE_HISTORY.md#report-release0319productionbuild)、[0.3.18](ANDROID_RELEASE_HISTORY.md#report-release0318productionbuild)、[0.3.17](ANDROID_RELEASE_HISTORY.md#report-release0317productionbuild)；0.3.16 的完整构建与静态检查记录见 [对应报告](ANDROID_RELEASE_HISTORY.md#report-release0316productionbuild)。两者均为 EAS `preview` 本地 Release 内部 APK，不代表商店发布。

## 历史 0.3.11 产物

| 文件 | 状态 | Profile 与开关 | applicationId | ABI | Git SHA |
| --- | --- | --- | --- | --- | --- |
| `轻食记-0.3.11-vc27-singlerequest-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.11-vc27-singlerequest-arm64.apk`） | 整改前基线候选，不代表本轮整改 | single-request，开启 | com.aihealth.mvp | arm64-v8a | 审计关联 272a59455f8355f12e3102b0b954727389e25229 |
| `轻食记-0.3.11-vc27-singlerequest-universal.apk`（文件未收录在当前工作区） | 历史废弃，不可分发，原位保留 | single-request，开启 | com.aihealth.mvp | arm64-v8a、armeabi-v7a、x86、x86_64 | 早于 272a594，确切 SHA 未验证 |

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| 0.3.11 ARM64 | 35,434,412 | 57d3d03d863a34803e8b1b1210ce2944f69b73968fa414db6d6a3674debfa2e7 |
| 0.3.11 Universal | 106,532,239 | 5185e67ec41a861129095c3da8837dd489e267ea5ca3ef56a9bef0a448cbf075 |

## 0.3.12 / vc28 修复前历史构建（两份未通过静态验收）

本轮 HEAD 为 3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a，EAS CLI 为 27.3.0。以下两份 APK 均读取到包名 com.aihealth.mvp.single、版本 0.3.12 / 28、显示名「轻食记·单次请求内测」、仅 arm64-v8a，签名证书 SHA-256 与测试包 EAS 凭据匹配。

| 文件 | 状态 | Profile 证据 | applicationId | ABI | Git SHA 声明 |
| --- | --- | --- | --- | --- | --- |
| `轻食记-0.3.12-vc28-single-request-arm64.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64.apk`） | 构建成功；项目 APK 校验器失败，不可分发 | 构建命令使用 single-request；APK Manifest 缺少校验器要求的 profile 元数据 | com.aihealth.mvp.single | arm64-v8a | 构建时 HEAD 已核对；APK Manifest 未嵌入校验器所需 Git SHA 元数据 |
| `轻食记-0.3.12-vc28-single-request-arm64-verified.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-verified.apk`） | 构建成功；项目 APK 校验器失败，不可分发 | app config 解析列出 single-request 元数据插件；最终 Manifest 仍缺 profile 元数据 | com.aihealth.mvp.single | arm64-v8a | 构建输入为 3f80c633b8f3bf7a88b596a21c03b4fa5825ea8a；APK Manifest 未嵌入校验器所需 Git SHA 元数据 |

| 文件 | 字节数 | SHA-256 | 签名证书 SHA-256 |
| --- | ---: | --- | --- |
| 0.3.12 指定目标文件 | 35,463,880 | 2e2d24a3b255924c9c2bdd30353e94fb2c73b2d023241a5aecffa54e6ff0f591 | 710af756c3a43bc542836bf50b2b23e8b664c0500701bcf4bd75f507590cf101 |
| 0.3.12 元数据重跑文件 | 35,463,880 | 2728b9401745b72c8039722efb101ac7dd01eeabeec031e3c3ad2a470887d9b6 | 710af756c3a43bc542836bf50b2b23e8b664c0500701bcf4bd75f507590cf101 |

EAS single 包凭据的公开证书 SHA-256 为 71:0A:F7:56:C3:A4:3B:C5:42:83:6B:F5:0B:2B:23:E8:B6:64:C0:50:07:01:BC:F4:BD:75:F5:07:59:0C:F1:01。正式包 com.aihealth.mvp 使用不同证书。APK 签名经 apksigner 验证有效。

项目校验器 scripts/verify-android-apk.cjs 要求包名、版本、私有存储设置、profile、Git SHA、单次开关和 ABI 均与预期一致。两份新 APK 的包名、版本、私有存储设置与 ABI 检查符合；校验器在 profile 元数据处失败，后续 Git SHA 与 singleRequest 元数据无法通过。两份 APK 均不得作为审核通过的产物。

## 构建日志

| 日志 | 结果 |
| --- | --- |
| [指定命令构建日志](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-final-cli27.3.log) | EAS Local Build 与 Gradle 成功；静态校验器失败 |
| [不完整元数据变量探测日志](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3.log) | Expo app config 解析失败，未构建 APK |
| [完整元数据变量重跑日志](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-verified-cli27.3-rerun.log) | EAS Local Build 与 Gradle 成功；最终 APK 仍缺校验器元数据 |
| [早期 DNS 失败日志](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28.log) | 原样保留 |
| [早期本地依赖失败日志](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-retry1.log) | 原样保留 |

## BUILD-METADATA-FIX FINAL：最终静态验收通过

修复提交与构建前 HEAD：`c58708a95453b8b5ee07e1f92bd8dcb80041ce5b`。使用 EAS Local Build、固定 CLI 27.3.0 构建；退出码 0。版本保持 0.3.12/vc28，SQLite v10。新产物未覆盖下方任何历史 APK。

| 文件 | 状态 | Profile / 单次保护 | applicationId | ABI | Git SHA |
|---|---|---|---|---|---|
| `轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk`（原链接失效：`../../health-ai-app/artifacts/轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk`） | **静态验收 PASS，可进入 Android 双包并装测试** | single-request；Bundle 常量 true；每次授权额度 1 | com.aihealth.mvp.single | arm64-v8a | c58708a95453b8b5ee07e1f92bd8dcb80041ce5b |

| 文件 | 字节数 | SHA-256 | 签名证书 SHA-256 |
|---|---:|---|---|
| 最终 metadatafix APK | 35,464,120 | `ffc03ae05345afa48384923a832d3817b579f34cd9ceb65f2d0c0a8113a2dccf` | `710af756c3a43bc542836bf50b2b23e8b664c0500701bcf4bd75f507590cf101` |

最终 APK Manifest 有且仅有以下值各一条：

| `android:name` | `android:value` |
|---|---|
| `com.aihealth.build.profile` | `single-request` |
| `com.aihealth.build.gitSha` | `c58708a95453b8b5ee07e1f92bd8dcb80041ce5b` |
| `com.aihealth.build.singleRequest` | `true` |

`npm run verify:apk -- single-request c58708a95453b8b5ee07e1f92bd8dcb80041ce5b artifacts/轻食记-0.3.12-vc28-single-request-arm64-metadatafix.apk`：**PASS**。Manifest 包名、版本、私有存储设置和元数据匹配；归档 ABI 仅 arm64-v8a。Hermes HBC 实际反汇编确认 single-request 常量为 true，`grantJobConsent` 开启分支使用预算 1，Bundle 含单次费用确认文案。`apksigner` 验证签名有效，证书 SHA-256 与 single 包 EAS 凭据公开指纹一致，并与正式包证书不同。应用显示名为「轻食记·单次请求内测」。

| 日志 | 结果 |
|---|---|
| [最终构建日志（脱敏）](../../health-ai-app/artifacts/eas-local-single-request-0.3.12-vc28-metadatafix.log) | 唯一一次修复后构建，Gradle 与 EAS 成功，退出码 0 |

此前两份失败 APK 及所有历史日志仍原位保留。正式包 `com.aihealth.mvp`、preview 生产请求策略未修改；本轮未构建正式包、未安装 APK、未调用真实 DeepSeek。真机双包并装与运行期隔离仍待 Android 验收。构建 SHA 是 APK 内的构建声明；签名、Git 状态和构建前 HEAD 另行核查。

该校验器验证 APK 中嵌入的 Git SHA 声明，不构成独立源码来源证明。真机共存安装与运行期行为，以及真实 DeepSeek 请求，均未在本轮验证。
