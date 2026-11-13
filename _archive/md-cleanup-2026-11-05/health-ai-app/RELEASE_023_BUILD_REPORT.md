# 0.2.3 Preview 构建报告（历史 Git 阻断记录）

> 后续状态更新：用户已提交 `5f95f994273142f5f62d3758dec9daa5968ee427`，提交后门禁通过。依原指令启动的云构建 `8621ec8e-1365-4792-8072-f96f858d33d9` 已按后续指令取消。最终交付改为 EAS 本地构建，详见 `LOCAL_ANDROID_BUILD_023_REPORT.md`；下方保留当时阻断记录，不代表当前发布状态。

日期：2026-11-03。状态：**BLOCKED_GIT_COMMIT / 未启动构建**。

## Git 核对

仓库：`/Users/initial512/Desktop/AI健康APP`；分支 `ui/qingshi-redesign`；HEAD `48c0e1394a89e2bed40d3f5b930ce894dfbb0ec7`。暂存区为空。

本次只读复核确认已有 12 个修改/新增文件均属于 Round 4 与 4.1：根 .easignore、package/lock、版本一致性测试、Jest 配置、4 个 UI 行为测试、3 个交付文档。未发现无关文件。本轮仅新增本阻断报告，最终待提交集合为下方列出的 13 个文件。代码差异没有涉及 App.tsx、业务源码、SQLite schema、费用授权或原生源码。未改生产代码或依赖。

当前会话文件系统策略仍明确将 `.git` 设为只读。POSIX 信息显示目录及索引属于 initial512，索引模式 644，未发现显式 ACL；不能将策略限制解释为磁盘权限损坏。遵循用户要求，没有再次尝试写索引，也没有申请绕过策略、sudo、chmod、chown、删除 index 或替换 .git。没有创建提交、推送或运行 EAS Build。

## 当前残余依赖风险复核

本轮联网 npm audit 完整结果：46 项（1 low、45 moderate、0 high、0 critical）；omit=dev：13 项 moderate，0 high/critical。审计命令退出 1 表示仍有低/中级告警，并非检查未执行。原始 JSON 暂存于 `/private/tmp/r42-audit.json` 与 `/private/tmp/r42-audit-prod.json`。

| 根 advisory / 安装版本 | 分类与可达性 | 缓解与暂不升级理由 |
|---|---|---|
| [glob GHSA-3g3m-2fjr-6pw4 / CVE-2026-118773](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4)，13.0.6、10.5.0；受影响 9–14.0.1，补丁 14.0.2 | 原生生成/Metro/Expo CLI，以及 Jest 文件发现。AbortSignal 取消后仍遍历文件，影响工具进程资源；需要相关异步 glob 和取消路径。未证实来自 Android 用户输入的调用链 | 只对已审查仓库运行工具，避免不可信文件树与外部 glob 模式，使用进程级超时。14 是跨主版本替换，父依赖约束尚未验证，不在本轮强制 override |
| [minimatch GHSA-g3hv-75wg-m249 / CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249)，3.1.5、9.0.9、10.2.6；受影响 <11.0.1，补丁 11.0.1 | Expo fingerprint/glob 及 Jest/ESLint 工具。上游描述的模式放大发生在 optimizationLevel >=2，需攻击者控制复杂模式；未发现业务输入进入此 API | 保持构建/测试 glob 配置为仓库受控输入，不处理外部模式；升级到 11 涉及多个父依赖主版本兼容性，暂不全量更新 |
| [deepmerge GHSA-gcqx-w48m-w2h4 / CVE-2026-93753](https://github.com/advisories/GHSA-gcqx-w48m-w2h4)，4.3.1；受影响 4.2.0–4.3.1，无公告补丁 | 开发测试工具。jest-config/build/index.js 确有 require 与配置合并调用；需要恶意配置对象造成返回对象原型污染。omit=dev 不包含此节点 | 只运行受信 Jest 配置；不加载第三方提供的任意测试配置。不改测试框架或使用 audit 推荐的主版本回退 |

46/13 是包含父包传播的节点计数，根 advisory 为上述三类。datetimepicker 的告警经 expo 传播，splash-screen 经 config-plugins 传播，没有独立原生组件漏洞证据。应用 App.tsx/src/modules 未发现这些依赖的直接导入；本轮未生成 JS bundle，因此这是静态可达性结论，不能作为 APK 产物级“完全不包含”证明。

运行时代码分类结论：未发现明确可利用的 Android 高风险运行时路径。原生构建链与开发测试工具存在上述受控输入下的残余风险；没有隐藏告警，也没有新的风险升级。本报告不代替所有残余告警的风险批准。

## 门禁与产物状态

本轮执行：Git 状态/差异/归属核对、在线完整及生产 audit、密钥扫描（549 个项目文本文件）、git diff --check，均完成；audit 仍有如上 low/moderate。报告生成后再扫描。

Round 4.1 的 323/323、Expo Doctor 20/20、兼容检查、autolinking 和官方 EAS archive PASS 是上一轮结果。本轮尚无独立提交，未把这些历史结果冒充“提交后复验”。按照用户的 Git 阻断分支，停止在构建前，等待用户正常终端提交后执行全部门禁。

目标配置仍为 0.2.3 / 8 / com.aihealth.mvp，EAS 项目与签名配置未改。无新 Build ID、构建时间、APK 路径/哈希/签名证书或对应源码 SHA；桌面旧 0.2.2 APK 保留。覆盖升级需要包名相同、签名兼容且 versionCode 递增；目前只确认配置版本递增，签名和真实数据保留仍未验证。

## 在 Mac 正常终端手动固定基线

请分两步执行。第一段只在分支、HEAD 和空暂存区符合本次核对结果时暂存；若断言失败，停止并重新核对。此命令不修改权限、不使用 add -A，也不含构建或 push。

```sh
(
set -e
cd '/Users/initial512/Desktop/AI健康APP'
test "$(git branch --show-current)" = 'ui/qingshi-redesign'
test "$(git rev-parse HEAD)" = '48c0e1394a89e2bed40d3f5b930ce894dfbb0ec7'
git diff --cached --quiet
git add -- \
  .easignore \
  health-ai-app/package.json \
  health-ai-app/package-lock.json \
  health-ai-app/__tests__/wave1.test.ts \
  health-ai-app/jest.config.cjs \
  health-ai-app/__tests__/ui/ai-key-confirmations.test.tsx \
  health-ai-app/__tests__/ui/critical-components.test.tsx \
  health-ai-app/__tests__/ui/health-profile.test.tsx \
  health-ai-app/__tests__/ui/records-camera.test.tsx \
  health-ai-app/INTEGRATION_RELEASE_023_REPORT.md \
  health-ai-app/ANDROID_MANUAL_ACCEPTANCE_023.md \
  health-ai-app/DEPENDENCY_SECURITY_FIX_023_REPORT.md \
  health-ai-app/RELEASE_023_BUILD_REPORT.md
git diff --cached --check
git diff --cached --stat
git diff --cached --name-only
)
```

核对输出仅包含上述 13 个文件，再执行：

```sh
cd '/Users/initial512/Desktop/AI健康APP'
git commit -m 'chore: prepare 0.2.3 integration tests and SDK 58 security patches'
git rev-parse HEAD
git status --short
```

如果普通终端也发生权限或钩子错误，保留原始错误并停止，不添加绕过钩子或权限的参数。提交成功后提供完整 SHA 和 git status 输出；本任务将从“提交后门禁复验”继续，不自动使用本报告中的旧质量结果启动构建。

## 待提交后继续的人工验收更新

依照本轮“Git 阻断时只交付命令与阻断报告”的要求，未修改既有验收清单。后续更新应明确补充 Expo 58.0.22、RN 0.88.1、SQLite 58.0.15 的真机检查，0.2.2→0.2.3 数据/SecureStore 保留、NativeConfig 字体快照、相机/相册权限、字体缩放和 Key 分步重测/费用授权。真实 AI 请求仍需用户单独明确同意。没有安装、操作手机或接触用户数据。
