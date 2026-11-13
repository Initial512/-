# 项目清理与文档规范化报告｜Round 5

日期：2026-11-03（Asia/Shanghai）。复用本路径为**唯一当前清理报告**；末尾保留原始历史清理/备份证据，不另生成重复总结报告。

## 1. 结论与边界

完成全仓文件元数据盘点、引用辅助分析、A/B/C/D分类、README重写、唯一进度更新、设计/技术入口纠偏和审计内容精简。**仅删除1个已跟踪的无效空锁文件（90字节）**。没有批量删除APK、日志、截图、快照或缓存来制造空间收益。

当前代码版本0.2.3/8，Expo SDK58/RN0.88.1、SQLite迁移v5、Qingshi UI与本地EAS构建已经复核。当前verify **371/371 PASS、0 skipped**；用户曾反馈0.2.3汇总“验收通过”，不扩展为所有后续UI和所有机型通过。

本轮无业务/Schema/费用授权/UI/依赖修改，无APK构建、设备操作、真实AI请求或远程推送。

**Git阻断仍存在：** 分支ui/qingshi-redesign，起始HEAD `70459f28d2bf318a9b1d7dd07e56960682c84698`。所谓“Splash已经建立基线”的前置条件与现场不一致：三项UI改动仍未提交。当前会话明确将.git设为只读，没有写索引、修改权限或创建提交。独立可回退提交仍需用户在正常终端完成，命令见第9节；不声称这个门禁已完成。

## 2. 全仓清单与计量口径

机器清单：[/private/tmp/round5-file-inventory.csv](/private/tmp/round5-file-inventory.csv)，包含**每个文件**的相对路径、前后大小、创建/修改时间、tracked/ignored状态、范围、分类、引用来源、敏感性标记、动作与判定理由。D候选可按category=D筛选；不是另一份文字总结报告，未将庞大的依赖清单加入仓库。初始JSON、重复哈希和产物身份明细也留在本机 `/private/tmp/round5-*`；长期保存可由用户归档这些附件。

扫描包括仓库根与App子目录，包含Git、node_modules和本地生成文件的元数据。普通项目文本提取Markdown/HTML/CSS/配置/源码路径，再对实际清理候选手工追踪；动态导入、Metro/Expo/autolinking/脚本变量不能仅靠静态扫描排除。保留的未知项标记未完全验证，不假称每个二进制/私有数据都已人工判读。

| 范围（互斥） | 清理前文件 / 字节 | 清理后文件 / 字节 |
|---|---:|---:|
| project | 1,141 / 1,381,763,659 | 1,140 / 1,381,763,053 |
| generated | 1,722 / 2,860,526,087 | 1,722 / 2,860,526,087 |
| dependencies | 74,161 / 714,194,724 | 74,161 / 714,194,724 |
| git | 199 / 435,401,810 | 199 / 435,401,810 |
| 总计 | 77,223 / 5,391,886,280 | 77,222 / 5,391,885,674 |

单位为文件逻辑字节（不是磁盘分配空间），不跟随符号链接；目录体积按其下文件求和。project排除Git、依赖、生成目录；generated包含根android/build/.gradle/.cxx等，所以不是“全部可删”。文件时间来自本机文件系统，并非源代码提交或APK内部构建时间。

大部分体积来自忽略的APK、原生输出及设备证据；本轮不删除这些D材料。新当前说明与保留的历史折叠区可能增加部分Markdown体积，空间净变化不是本轮价值指标。

## 3. 分类与实际动作

| 分类 | 初始project文件数 | 处理 |
|---|---:|---|
| A 必须保留 | 182 | 源码、迁移、测试、NativeConfig、资源、配置、当前文档入口保留；代码哈希核对 |
| B 保留精简 | 58 | 主要处理3份审计文件；旧设计入口明确历史身份，不删除其消费者与批准记录 |
| C 确定可清理 | 25 | 1个根空锁文件删除；project内24个Finder缓存保留。全仓Finder缓存共161个，未执行删除 |
| D 先确认 | 876 | APK/快照/发布身份/设备日志/媒体/原型及用途未明材料保留；完整候选见CSV |

### 唯一实际删除

`/package-lock.json`（仓库根、90字节、Git跟踪）：packages={}，根目录没有package.json。真正应用依赖由 `health-ai-app/package.json` 与其配套lockfile管理。

曾出现两个静态假阳性引用：wave1.test.ts里的root是测试目录上一级App目录；export-preview-source.py的root是脚本parents[1]即App目录。它们使用的都是App锁文件，不是本次删除项。旧文档记录过根空文件，这是历史上下文而非运行依赖。有效.easignore也已排除根锁文件，官方归档再次通过。App package/lock未改，锁SHA-256仍为 `dea6a49cf894897a26b0983587a442c3d5b8e80724201ae5e8d3bcf5386e280b`。

该删除和文档修改均是跟踪文件，可通过独立清理提交的父版本逐路径恢复。因为当前没有Git写权限，未执行任何不能由该提交恢复的忽略缓存清理。没有删除SQLite、迁移、测试、密钥或原生源码。

### 审计精简前后（字节 / 行）

| 文件 | 前 | 后 |
|---|---:|---:|
| `health-ai-app/FULL_CODE_AUDIT_REPORT.md` | 36,829 / 277 | 15,288 / 112 |
| `health-ai-app/CODE_AUDIT_FIX_ROUND1_REPORT.md` | 10,627 / 113 | 1,575 / 18 |
| `health-ai-app/CODE_AUDIT_FIX_ROUND3_REPORT.md` | 8,956 / 94 | 1,936 / 27 |

FULL保留全部7项原问题证据与旧行号，但加当前处置台账；Round1保留四项决策、not_sent/uncertain边界与303项历史结果；Round3保留触发矩阵、25次render计数证据、313项历史结果与残余风险。原始完整跟踪版本可在起始HEAD同路径读取。Round2包含桌面APK等独特元数据，依赖/发布/签名报告也可能是唯一溯源材料，保持原文。

PROJECT_PROGRESS和设计入口原文折叠保留，特别是历史进度可能包含本机健康资料/设备细节；没有为了缩减文档删除真实健康数据或备份线索。原技术设计和PRD仅增加历史/当前优先级说明，不改原需求。

## 4. 重复资源实际引用追踪

共发现13组内容哈希相同的project文件。并没有发现可不经上下文判断就删除的一批Markdown副本。

| 组 | 单件字节 | 实际路径 | 决定 |
|---|---:|---|---|
| 1 | 153,297 | `health-ai-app/docs/design/qingshi-redesign/v6/screenshots/02-diet.png`<br>`health-ai-app/docs/design/qingshi-redesign/v5/screenshots/02-diet.png` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 2 | 136,210 | `health-ai-app/docs/design/qingshi-redesign/v8/screenshots/04b-settings-flag-off.png`<br>`health-ai-app/docs/design/qingshi-redesign/v7/screenshots/04-settings.png` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 3 | 111,576 | `health-ai-app/docs/design/qingshi-redesign/v9/screenshots/08-onboarding-00-welcome.png`<br>`health-ai-app/docs/design/qingshi-redesign/v8.1/screenshots/08-onboarding-00-welcome.png` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 4 | 51,274 | `health-ai-app/docs/design/qingshi-redesign/v4/screenshots/05-exercise.png`<br>`health-ai-app/docs/design/qingshi-redesign/v3/screenshots/05-exercise.png` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 5 | 78 | `health-ai-app/docs/releases/local023/expo-doctor.log`<br>`health-ai-app/docs/releases/splash-cream-023/expo-doctor.log`<br>`health-ai-app/docs/evidence/m0-mac-expo-doctor.log`<br>`health-ai-app/docs/evidence/m1-2-expo-doctor.log`<br>`health-ai-app/docs/evidence/m1-1-expo-doctor.log` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 6 | 28 | `health-ai-app/docs/releases/local023/expo-check.log`<br>`health-ai-app/docs/releases/splash-cream-023/expo-check.log`<br>`health-ai-app/docs/evidence/m1-2-expo-install-check.log` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 7 | 8,202 | `health-ai-app/docs/releases/local023/audit-production.json`<br>`health-ai-app/docs/releases/splash-cream-023/audit-production.json` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 8 | 2,283 | `health-ai-app/docs/releases/local023/autolink-verify.log`<br>`health-ai-app/docs/releases/splash-cream-023/autolink.log` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 9 | 44 | `health-ai-app/docs/releases/local023/cloud-build-cancelled.log`<br>`health-ai-app/docs/evidence/moonlight-superseded-build.log` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 10 | 237,901 | `health-ai-app/docs/releases/splash-cream-023/apk-day.png`<br>`health-ai-app/docs/releases/splash-cream-023/apk-night.png`<br>`health-ai-app/docs/releases/splash-cream-023/generated-native/drawable-xxxhdpi.png`<br>`health-ai-app/docs/releases/splash-cream-023/generated-native/drawable-night-xxxhdpi.png` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 11 | 36 | `health-ai-app/docs/evidence/glass-lab/00-install-retry.log`<br>`health-ai-app/docs/evidence/m1-2-device/01-install-upgrade.log`<br>`health-ai-app/docs/evidence/moonlight-device/01-install-upgrade.log` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 12 | 584,137 | `health-ai-app/docs/evidence/m1-1-device/test-photo/meal-test.jpg`<br>`docs/design/round-4/visual/assets/meal-test.jpg` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |
| 13 | 1,510,457 | `health-ai-app/assets/moonlight-background.png`<br>`docs/design/round-4/visual/assets/moonlight-background.png` | 保留；引用/上下文见CSV，不以重复哈希直接删证据 |

例如v3/v4的运动截图各被所在版本REPORT引用；v5/v6饮食截图和v8/v7设置截图亦有不同历史消费者。4张Splash导出PNG虽然像素相同，分别证明打包与生成、日间与夜间路径，不当作无用途副本。meal-test与旧背景图片被原型HTML/CSS或历史证据引用；仍有消费者的moonlight组件、Kotlin/Expo模块与资源不按名称清理。

## 5. 待用户批准的D类清单

以下10个APK/源码快照都原样保留，已只读读取实际身份/哈希；APK文件名不作为版本或源码证明。桌面0.2.2在仓库外，不在清理范围，仍保留。

| 路径 | 字节 | 跟踪状态 | APK实际元数据或类型 | SHA-256 |
|---|---:|---|---|---|
| `health-ai-app/AI健康管理-native-test-256fb26b.apk` | 84,156,170 | ignored/untracked | `com.aihealth.mvp.nativeconfigtest	5	0.2.0` | `7b60b17c00229f7bafc63c4821053074543b13023d9a1d2f649b3c21d00a680d` |
| `health-ai-app/AI健康管理-0.2.1-preview-2660ebd0.apk` | 84,904,098 | ignored/untracked | `com.aihealth.mvp	6	0.2.1` | `125fc60fe5768c1985d7701a62dac94c718e7f856301dd4e6ea77c08e900833c` |
| `health-ai-app/AI健康管理-0.2.0-preview-c532f41c.apk` | 84,106,906 | ignored/untracked | `com.aihealth.mvp	5	0.2.0` | `e87eeb225174ba4f663ae97bd8d0f077088214f36ce43b87f8e54102dc967d27` |
| `health-ai-app/artifacts/AI健康管理-0.2.3-local-release-9f9c5f0.apk` | 106,648,560 | ignored/untracked | `com.aihealth.mvp	8	0.2.3` | `a84c108fc58373c53499bcf5b37406a44a2b436ee76b4ea0f1872eed4547104e` |
| `health-ai-app/artifacts/轻食记-0.2.3-splash-cream-test.apk` | 107,421,792 | ignored/untracked | `com.aihealth.mvp	8	0.2.3` | `b20683324890fee20c08381d81895efb16a532e7a204db780f6270cbf041d3d8` |
| `health-ai-app/artifacts/AI健康管理-0.2.3-local-release-1bad492.apk` | 106,648,620 | ignored/untracked | `com.aihealth.mvp	8	0.2.3` | `e4e9b87007a40fe3ea9e487acea2e259dbe451a9dd905f5d3588c3c41e455a53` |
| `health-ai-app/artifacts/AI健康管理-0.2.3-local-release-5f95f99.apk` | 106,645,492 | ignored/untracked | `com.aihealth.mvp	8	0.2.3` | `e812995af54e8b34e8f4c9414c3cf104a7e542a1a748950bf71fe4068c5a172f` |
| `health-ai-app/artifacts/轻食记-0.2.3-local-release-2f4145f.apk` | 106,652,760 | ignored/untracked | `com.aihealth.mvp	8	0.2.3` | `1ce46ecd4c7e3b656a46cea1bdd6e30360c6e220805f8391268bf95ccc551075` |
| `health-ai-app/docs/releases/local023/source-snapshot.tar` | 4,147,200 | tracked | `source snapshot` | `96ed179d0557ae57ddb57f535dab8b34886b1a2651f5f3353d8ba7f6baaf961a` |
| `health-ai-app/docs/releases/splash-cream-023/source-snapshot.tar` | 4,167,680 | ignored/untracked | `source snapshot` | `dc8c389a1d8803421c85c62feea53d4c9ab869b8d829a22d49765d444db09ec5` |

其余D候选按目录分组如下，CSV含逐文件时间、大小、引用与敏感性标记：

- `health-ai-app/docs/evidence/`：479文件、444.98MiB的早期/Glass/设备证据，可能含真实照片、健康数据、设备标识及唯一复现过程；不因方案放弃就删除。
- `health-ai-app/docs/releases/`：44文件、9.36MiB，本地构建、源快照、签名、哈希、输入比对和日志；含当前未提交Splash证据。
- `health-ai-app/docs/native-config/`、`docs/integration-021/`：原生注册、DEX、归档与旧APK验证依据。
- 仓库与App下历史设计screenshots/renders/references、`.screenshots/`、原型HTML/脚本及未知临时配置：可能是唯一批准或复现记录，引用链未完全证明可删。
- Git元数据、签名/凭证、实际数据和备份：保护，不属于常规“释放空间”建议。
- generated约2.66GiB中的旧原生工程、APK/debug输出、Gradle缓存：需细分后另批确认；不能把整个android目录视作缓存。纯Finder缓存虽属C也因本轮独立Git回退要求未动。

批准时请明确“具体路径/目录范围、保留哪个可用APK/快照、外部备份与恢复方式”。本轮没有预选批准，没有使用git clean或无差别rm -rf。

## 6. 文档一致性与验收纠偏

| 原冲突 | 当前处理 |
|---|---|
| README把月白/31屏冻结当当前产品 | 当前Qingshi；31屏及旧prototype是历史/规划，不等于已完成 |
| README主推云构建、称不用本地SDK | 主推已证实的EAS --local，解释远程签名/认证与本机编译区别 |
| 进度把0.1.3当最近验收、0.2.0待构建 | 当前0.2.3/8；记录本地Release及用户汇总反馈，后续快照单列 |
| 以历史323等测试数代替当前执行 | 当前371，历史303/313/323仅在里程碑或原报告时点出现 |
| 营养引擎/数据库规划混为已完成 | 当前AI营养字段估算与本地目标公式已接入；完整食品数据库未实现 |
| 运动、真实体重与31屏稿件存在便算完成 | 运动仍空状态，开发态体重合成预览不等于正式数据功能 |
| Splash声称有已提交基线 | 起始现场三项UI仍未提交；记录实际HEAD、工作区和独立快照 |
| 构建成功等于全部设备PASS | 用户仅汇总验收0.2.3；Splash Android12/16、确认页小屏等仍待真机 |
| 旧进度包含个人路径/健康或设备记录 | README移除绝对个人路径/凭证；原历史数据折叠保留、标隐私风险待批准 |

README的核心功能、架构、目录、环境、运行、测试、安全、版本与本地构建全部重写，链接唯一进度。当前README/进度/设计/审计的活动区链接均存在；历史区的旧路径/旧状态不自动当成当前要求。技术设计/PRD/实施计划的旧正文保留，但明确当前实现与进度优先。

## 7. 验证证据与隐私限制

- npm run verify：337/337 Node +34/34 RN组件，371/371、0 skipped；TypeScript与ESLint由verify实际执行，PASS。
- App密钥扫描603项目文本文件PASS；另对全仓673文本文件（包括大日志流式读取）执行已知sk-模式扫描，0命中。二进制/截图/录屏/压缩快照及任意凭证/真实健康语义仍需人工，不能将模式扫描写成全隐私PASS。
- 初始小文本扫描39份有本机绝对路径指示；未复制其值进README。真实媒体/历史数据保留并标D，未打开或修改用户数据库。
- Expo install --check PASS；Expo Doctor20/20；public config解析0.2.3/8/com.aihealth.mvp；autolinking resolve/verify PASS，NativeConfig仍可发现。
- npm audit完整：1 low、45 moderate、0 high/critical；omit=dev：13 moderate、0 high/critical。未隐藏警告、升级依赖或把开发链告警冒称Android可利用漏洞。
- 官方本地archive：129文件、4,060,666字节；全部与工作区输入一致，3个Kotlin源码及Gradle/module config/启动插件/图片/package/lock完整，无docs/Git/用户媒体/DB/APK/缓存等禁止输入。无APK构建。
- 当前生产源、原UI工作及其未跟踪证据42文件均哈希未变；项目package/lock/EAS配置没有本轮变动。git diff --check PASS。

本轮执行日志、官方归档和扫描明细位于 `/private/tmp/round5-*`，未新增多份文字报告或把扫描依赖输出塞入生产仓库。

## 8. 保留证据与剩余风险

现有可用APK、全部发布源快照与签名材料、真实测试数据、空crash日志等负证据都保留；“空日志”可能表示当时无崩溃，并非确认无用。历史证据带隐私时不得无脱敏公开，忽略规则只防常规上传，不能防手工泄露。未修改原有运行时引用组件或NativeConfig。

主要剩余事项是Git独立提交、D类处置批准、未提交UI及真机验收、Low/Moderate依赖和长列表/应用组合职责。盘点未宣称整个缓存目录、所有媒体或所有动态调用均已穷尽审查。目录不会因保留证据瞬间变小，后续可经用户批准移到受控外部归档，而非冒险删除。

## 9. 独立Git提交与回滚（待正常终端执行）

当前暂存区为空；没有创建本轮提交，不能宣称已形成回退SHA。下面只暂存**本轮12个已核对的文档/根空锁文件路径**，不包括饮食/Splash/确认页代码或未提交证据。不要使用add -A；执行前重新核对工作区。若先提交UI导致HEAD变化，下面仍只匹配本轮文档范围。

```sh
(
set -e
cd '/Users/initial512/Desktop/AI健康APP'
test "$(git branch --show-current)" = 'ui/qingshi-redesign'
git diff --cached --quiet
git add -- \
  README.md \
  PROJECT_PROGRESS.md \
  'AI健康管理App_MVP1.0_完整PRD_v3.4.md' \
  'AI健康管理App_MVP1.0_技术设计_v1.1.md' \
  docs/DESIGN.md \
  docs/design/README.md \
  docs/ROUND4_IMPLEMENTATION_PLAN.md \
  docs/PROJECT_CLEANUP_REPORT.md \
  health-ai-app/FULL_CODE_AUDIT_REPORT.md \
  health-ai-app/CODE_AUDIT_FIX_ROUND1_REPORT.md \
  health-ai-app/CODE_AUDIT_FIX_ROUND3_REPORT.md \
  package-lock.json
git diff --cached --check
git diff --cached --stat
git diff --cached --name-only
)
```

确认暂存仅含上面12路径后：

```sh
git commit -m 'docs: normalize project status and consolidate audit history'
git rev-parse HEAD
git status --short
```

本轮涉及的跟踪文件可通过该提交父版本逐路径恢复（`git restore --source=<清理提交SHA>^ -- <上述具体路径>`，根空锁文件也可恢复）；不要reset整仓或覆盖其他UI工作。起始文档副本另在 `/private/tmp/round5-document-originals/`，不是新增长期仓库副本，不包含新获取的签名密钥。

## 10. 原始历史清理与备份记录

以下原文包含之前删除文件/独立备份的位置与唯一恢复证据，未改写、未删除；它的“当前”等措辞只适用于原日期，不能取代本报告前述现状。历史分类字母的含义也与本轮不同，不得直接据此重新执行旧删除或恢复命令。保留它是D类保护，不是又生成一份总结报告。

<details>
<summary>2026-10-28/29 原始清理报告（历史原文，含备份线索）</summary>

# 项目清理报告

日期：2026-10-28 · 授权：用户 2026-10-28 15:37 的清理指令 · 范围：文档、设计资产和确认废弃的原型文件

## 1. 结果一览

| 项 | 结果 |
|---|---|
| 删除文件 | 54 个（19.05 MB）。34 个 Git 里也有，20 个只存在于备份 |
| 清理前备份 | 项目外：`/Users/initial512/Desktop/AI健康APP-cleanup-backup-20261028/`。54 个文件原样副本 + 12 个被改写文件的改前版本，sha256 全部核对一致 |
| 恢复演练 | 已做。用恢复脚本还原到临时目录：53 个文件 sha256 全部一致，0 个不一致（`.DS_Store` 不还原）。临时目录已删 |
| 全项目文件数 | 560 → 508（不含 node_modules、.git、本报告自身） |
| 全项目体积 | 398.9 MB → 379.9 MB（减 19.0 MB） |
| 生产工程 `health-ai-app/` | 445 个文件，每个文件的 sha256 清理前后完全相同。源码、SQLite、DeepSeek、任务队列、营养逻辑、EAS 配置、证据，一个字节没动 |
| Git | 清理时：没有提交、没有暂存、没有 stash，HEAD 是 adc39d2。之后用户在 16:31 提交了 5e3bc82「R3」，清理结果已全部进入版本库（见第 12 节） |
| 设计稿能否打开 | 能。线框和三页稿用本机 Chrome 重新渲染，输出与清理前逐字节相同 |
| 链接检查 | 清理没有造成新的断链。还剩 7 处，都是清理前就有的（第 8 节） |

## 2. 做法

1. 扫描：560 个文件逐个记录大小、sha256、是否被 Git 跟踪；扫描 `git status`；建立引用关系（谁提到了谁）。
2. 分类：A 当前有效、B 废弃、C 历史证据、D 存疑。不按日期或名字判断：Round 3 的 moonwhite-final.png 名字里有 final，但保留；round-3 的 states.png 名字普通，却是被取代的旧版，删除。有几个文件我打开图片对照过（见 B 类的 Round 3 状态板）。
3. 备份：项目外，先备份再动手。
4. 引用核查：54 个删除候选逐个在保留的文档和源码里搜路径和文件名。真实命中只有 1 处（第二轮的参考图分析提到 3 个同轮文件），已改成"已清理"标注；其余命中都是同名误报。
5. 两步删除：第一步 54 个文件的当前内容必须同时等于清单 sha256 和备份副本，全部通过才进第二步；第二步只用单文件删除，不递归删目录；最后只用 rmdir 移除变空的目录（8 个）。
6. 恢复演练、链接检查、设计稿渲染比对。

没有使用 `git clean`，没有对目录做递归删除。

## 3. 分类结果

### A. 当前有效（保留）

- 项目根：`README.md`（新）、`AI健康管理App_MVP1.0_完整PRD_v3.4.md`、`AI健康管理App_MVP1.0_技术设计_v1.1.md`（新，同步 Round 4）、`PROJECT_PROGRESS.md`、`GLASS_TECH_EVALUATION.md`
- `docs/DESIGN.md`（v0.5）
- `docs/design/README.md`（唯一设计入口）
- `docs/design/round-4/`（19 个文件）：IA 规格 v0.2、线框、CHANGE_MAP、`visual/`（视觉规范、三页稿、关键状态稿、渲染脚本和图）
- 生产工程：`health-ai-app/` 全部

### B. 已废弃（删除，54 个）

删除原因按组写在下面。路径写成纯文本，因为这些文件已不在项目里。"Git"列：已跟踪 = 也能用 Git 取回；未跟踪 = 只在备份里。

**R1 视觉候选（14 个，3.2 MB）**
原因：第一轮方案 A/B 的视觉候选。A/B 均未获用户认可，现行文档无引用。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/a-confirm.png | 125 KB | 已跟踪 |
| docs/design/a-history.png | 121 KB | 已跟踪 |
| docs/design/a-home.png | 121 KB | 已跟踪 |
| docs/design/a-profile.png | 109 KB | 已跟踪 |
| docs/design/a-result.png | 127 KB | 已跟踪 |
| docs/design/b-confirm.png | 118 KB | 已跟踪 |
| docs/design/b-history.png | 114 KB | 已跟踪 |
| docs/design/b-home.png | 116 KB | 已跟踪 |
| docs/design/b-profile.png | 102 KB | 已跟踪 |
| docs/design/b-result.png | 119 KB | 已跟踪 |
| docs/design/comparison.png | 289 KB | 已跟踪 |
| docs/design/dark-and-states.png | 484 KB | 已跟踪 |
| docs/design/direction-a.png | 657 KB | 已跟踪 |
| docs/design/direction-b.png | 628 KB | 已跟踪 |

**R1 重复文件（1 个，657 KB）**
原因：与 direction-a.png 逐字节相同（sha256 一致），无任何引用。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/direction-a_副本.png | 657 KB | 已跟踪 |

**R1 过程文件（9 个，62 KB）**
原因：第一轮 A/B 的生成脚本、样例数据、评审和工具记录；只被第一轮文件自己引用。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/contrast-report.json | 4 KB | 已跟踪 |
| docs/design/render_review.py | 15 KB | 已跟踪 |
| docs/design/sample-checks.json | <1 KB | 已跟踪 |
| docs/design/sample-data.json | <1 KB | 已跟踪 |
| docs/design/round-1-DESIGN.md | 15 KB | 已跟踪 |
| docs/design/UX_REVIEW.md | 6 KB | 已跟踪 |
| docs/design/SKILL_CAPABILITIES.md | 3 KB | 已跟踪 |
| docs/design/taste-a/direction.json | 8 KB | 已跟踪 |
| docs/design/taste-b/direction.json | 9 KB | 已跟踪 |

**R2 放弃候选（2 个，3.8 MB）**
原因：D「日常」已退出；第二轮状态板已被第三轮最终批准稿取代。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/round-2/d-everyday.png | 1.9 MB | 已跟踪 |
| docs/design/round-2/states.png | 1.9 MB | 已跟踪 |

**R2 旧规范与过程（7 个，63 KB）**
原因：第二轮候选的旧规范、文案、评审、检查和生成记录。DESIGN-v0.2.md 与 Git HEAD 里的根 DESIGN.md 逐字节相同。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/round-2/DESIGN-v0.2.md | 17 KB | 未跟踪 |
| docs/design/round-2/CONTENT.md | 4 KB | 已跟踪 |
| docs/design/round-2/REVIEW.md | 6 KB | 已跟踪 |
| docs/design/round-2/checks.json | 9 KB | 已跟踪 |
| docs/design/round-2/prompts.json | 17 KB | 已跟踪 |
| docs/design/round-2/verify_design.py | 2 KB | 已跟踪 |
| docs/design/round-2/taste/direction.json | 7 KB | 已跟踪 |

**R3 被取代的状态板（1 个，1.8 MB）**
原因：我打开对照过。它和 references/final-approved-glass-controls.png 是同一块四屏状态板（识别中、失败、展开、部分估算），早期版本的按钮是深色实心圆；最终批准版是玻璃按钮。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/round-3/states.png | 1.8 MB | 未跟踪 |

**R3 旧规范（3 个，46 KB）**
原因：旧版规范与落地文档，内容已并入 DESIGN v0.5 和 RN_IMPLEMENTATION.md（v0.5 用删除线保留了旧条文）。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/round-3/DESIGN-approved-v0.3.md | 17 KB | 未跟踪 |
| docs/design/round-3/DESIGN-v0.4.md | 19 KB | 未跟踪 |
| docs/design/round-3/RN_IMPLEMENTATION-design-v0.3.md | 10 KB | 未跟踪 |

**R3 过期检查（2 个，8 KB）**
原因：检查脚本按旧的 0.88 底色算对比度，并断言刚删除的 states.png 存在，留着只会报错。

| 文件 | 大小 | Git |
|---|---|---|
| docs/design/round-3/checks.json | 5 KB | 未跟踪 |
| docs/design/round-3/verify_design.py | 3 KB | 未跟踪 |

**product 未采用方案（13 个，8.6 MB）**
原因：用户未采用的信息架构提案及其低保真原型、对照图。原型里的两张图是生产资源的重复副本。该目录已整个移除。F-01 / F-02 的验收要点是其中唯一有用、别处没有的内容，已先并入 IA 规格 §6。

| 文件 | 大小 | Git |
|---|---|---|
| docs/product/IA_AND_INTERACTION_V1.md | 26 KB | 未跟踪 |
| docs/product/moonlight-structure-v1/UI_AUDIT.md | 5 KB | 未跟踪 |
| docs/product/moonlight-structure-v1/home-comparison.svg | 5.0 MB | 未跟踪 |
| docs/product/moonlight-structure-v1/home-structure-concept.png | 1.6 MB | 未跟踪 |
| docs/product/prototype-v1/BROWSER_REVIEW.md | 2 KB | 未跟踪 |
| docs/product/prototype-v1/README.md | 4 KB | 未跟踪 |
| docs/product/prototype-v1/assets/meal-test.jpg | 570 KB | 未跟踪 |
| docs/product/prototype-v1/assets/moonlight-background.png | 1.4 MB | 未跟踪 |
| docs/product/prototype-v1/check-logic.cjs | 3 KB | 未跟踪 |
| docs/product/prototype-v1/index.html | 3 KB | 未跟踪 |
| docs/product/prototype-v1/prototype.css | 10 KB | 未跟踪 |
| docs/product/prototype-v1/prototype.js | 20 KB | 未跟踪 |
| docs/product/.DS_Store | 6 KB | 未跟踪 |

**旧版基线（2 个，51 KB）**
原因：被 PRD V3.4 和技术设计 v1.1 取代，新版保留了全部旧条文（删除线）。两份原文都在 Git 提交 53b65d3。

| 文件 | 大小 | Git |
|---|---|---|
| AI健康管理App_MVP1.0_完整PRD_v3.3.md | 32 KB | 已跟踪 |
| AI健康管理App_MVP1.0_技术设计_v1.0.md | 19 KB | 已跟踪 |

随之移除的空目录（8 个）：docs/product（含 prototype-v1、prototype-v1/assets、moonlight-structure-v1）、docs/design/taste-a、docs/design/taste-b、docs/design/round-2/taste、docs/design/round-2/assets。

### C. 历史验证证据（保留）

| 位置 | 内容 |
|---|---|
| `health-ai-app/docs/evidence/` | 379 个文件，351.8 MB。M0 日志、`m1-1-device/`（52 个）、`m1-2-device/`（98 个）、`moonlight-device/`（94 个，0.1.3 真机验收）、`glass-lab/`（93 个） |
| `docs/M0_REPORT.md`、`docs/M1_1_REPORT.md`、`docs/M1_2_REPORT.md` | M0、M1-1、M1-2 的交付记录 |
| `health-ai-app/M1_1_ANDROID_TEST_REPORT.md`、`health-ai-app/M1_2_ANDROID_TEST_REPORT.md` | 真机验收报告 |
| `docs/MOONLIGHT_UI_REPORT.md`、`docs/MOONLIGHT_UI_ANDROID_TEST_REPORT.md` | 0.1.3 月白 UI 交付与真机验收 |
| `docs/ui-implementation/` | 源码复核、TRAE 验收单、背景资源说明、存档核对脚本 |
| `health-ai-app/docs/nutrition-method.md` | 营养计算方法与来源 |
| `docs/design/round-3/references/final-approved-glass-controls.png` | 最终批准的视觉基准 |

### D. 存疑（暂时不删，写明原因）

| 文件 | 为什么不删 |
|---|---|
| `health-ai-app/docs/evidence/glass-lab/`（93 个，107.7 MB） | Glass Lab 在真机上的原始数据（截图、4 段录屏、帧率、内存、崩溃记录），没有文档引用。Glass Lab 方案已放弃（见第 12 节），这批数据作为历史资料保留，不再用来选方案 |
| `docs/design/SCREEN_SPEC.md` | 第一轮页面规格，视觉已废弃。但建档页（IME 避让、必填校验）和历史列表（虚拟化、日期切换时旧请求不能覆盖新选择、返回时恢复滚动位置）的行为规则，Round 4 的 IA 规格还没收录。已在文件顶部写明保留原因。并入后可删 |
| `docs/design/round-2/REFERENCE_AND_SKILLS.md` | 你给的四张参考图的唯一分析。参考图本身要留（见下），分析文档跟着留 |
| `docs/design/round-2/c-moonlight.png`、`docs/design/round-2/references/`（4 张） | DESIGN.md 的视觉优先级写着"此前四张参考 → C月白原稿" |
| `docs/design/round-3/moonwhite-final.png` | 首页 + 识别结果主稿。相机还是深色实心（已被最终批准稿取代），但 VISUAL_SPEC 和真机验收报告都引用它 |
| `docs/design/round-3/glass-fallback-dark.png` | 无模糊降级与深色的唯一参考，没有替代品 |
| `docs/design/round-3/references/approved-glass-reference.png` | 最早批准的玻璃双页图，名字里有 approved，拿不准就留（图里的 900 / 640 kcal 是示例） |
| `docs/design/round-3/REVIEW.md`、`docs/design/round-3/prompts.json`、`docs/design/round-3/taste/direction.json` | 已批准稿的评审和生成来历。体积小，并入 DESIGN v0.6 时再决定 |
| 项目根 `package-lock.json` | 空的锁文件（Git 已跟踪）。像是误生成的，但 EAS 按 Git 根目录找项目，不是我的文件，不动 |
| `docs/ui-implementation/check_archive.py` | 0.1.3 构建存档核对脚本，下次构建还能用 |
| 14 个 `.DS_Store`、`.kiro/`、`.screenshots/.tmp` | Finder 或工具自己生成，已被 `.gitignore` 忽略，不属于本次范围；Finder 一打开文件夹就会重建 |

## 4. 备份

位置（项目外）：`/Users/initial512/Desktop/AI健康APP-cleanup-backup-20261028/`

| 内容 | 说明 |
|---|---|
| files 目录 | 54 个被删文件的原样副本，路径与项目内一致 |
| modified-before 目录 | 12 个被改写文件的改前版本 |
| MANIFEST.tsv | 每个文件的字节数、sha256、Git 状态、删除原因 |
| git-status-before.txt、git-head.txt | 清理前的完整 git status（所有未提交工作）和提交号 |
| inventory_before.json | 清理前 560 个文件的清单 |
| restore.sh、RESTORE.md | 恢复脚本和说明 |

恢复：在备份目录里运行 sh restore.sh，把文件放回项目（不覆盖已有文件）。只恢复一个：cp -p files/相对路径 项目路径/相对路径。已跟踪的文件也能用 git checkout -- 路径 取回。**未跟踪的 20 个文件只在这份备份里，请别删备份目录。**

## 5. 前后对比

统计范围：不含 `node_modules` 和 `.git`；清理后不含本报告自身（多 1 个文件）。

| 范围 | 清理前 | 清理后 | 变化 |
|---|---|---|---|
| 全项目 | 560 个 / 398.9 MB | 508 个 / 379.9 MB | −52 个 / −19.0 MB |
| 全项目（不含 .DS_Store） | 545 个 / 398.8 MB | 494 个 / 379.8 MB | −51 个 / −19.0 MB |
| `health-ai-app/`（生产工程） | 445 个 / 354.0 MB | 445 个 / 354.0 MB | 0 |
| 　其中 `docs/evidence/` | 379 个 / 351.8 MB | 379 个 / 351.8 MB | 0 |
| `docs/` | 98 个 / 44.7 MB | 47 个 / 25.7 MB | −51 个 / −19.0 MB |
| 　其中 `docs/design/` | 76 个 / 35.6 MB | 37 个 / 25.6 MB | −39 个 / −10.0 MB |
| 　其中 docs/product/（已移除） | 12 个 / 9.0 MB | 0 | −12 个 / −9.0 MB |
| 项目根文件 | 8 个 | 8 个 | 删 2（PRD v3.3、技术设计 v1.0），增 2（README、技术设计 v1.1） |

文件级：删除 54（含 1 个 .DS_Store）；新增 2；内容改动 13。减 52 = 删 54 − 增 2。

## 6. 文档同步

| 文件 | 改动 |
|---|---|
| `README.md`（项目根） | 新建。此前项目没有 README。写明当前基准、目录、怎么打开设计稿、证据位置、底线、备份和恢复 |
| `docs/design/README.md` | 重写，Round 4 是唯一当前入口；历史参考只列保留的 |
| `docs/design/round-2/README.md`、`docs/design/round-3/README.md` | 重写，只描述保留的文件，修好指向旧位置（项目根的 DESIGN.md）的链接 |
| `docs/DESIGN.md` | 去掉对已清理旧版的指向；视觉统一规范标 approved；QA 清单勾上"三页稿已确认" |
| `docs/design/round-4/visual/VISUAL_SPEC.md`、`index.html` | 标题和状态从"待确认 / 草案"改为"已确认（approved）"；展板图已重新渲染 |
| PRD V3.4 | 状态行；B2 写明归入 P1「手动高级编辑」；B1–B4 的措辞 |
| 技术设计 v1.1（新） | 处理 C19、C20：路由改为首页为根的堆栈整页；Key 不进首次引导；`needs_confirmation` 层级注；0.1.3 实际没用 Expo Router 的说明；M0-B 标为 PoC 界面。v1.0 原文用删除线保留 |
| IA 规格 v0.2 | 加 F-01 / F-02 验收要点；B1–B4 现状；下一步改为"补画其余整页" |
| `docs/design/round-4/CHANGE_MAP.md` | 保留作历史依据。C19、C20 改为已同步；C21 改为已移除；B1–B4 改为"处理 + 仍待决"；加清理记录 |
| `PROJECT_PROGRESS.md` | 文件索引改成真实路径；PRD / 技术设计版本；加 Round 4 一行 |
| `docs/design/SCREEN_SPEC.md`、`docs/design/round-2/REFERENCE_AND_SKILLS.md` | 顶部加保留原因 |

### B1–B4 与 C19 / C20 的处理

按已确认的约束 K4、K6、K7 和 DESIGN 既有规则处理。下面 B2、B4 里"对应"、"一起上线"是我对已确认约束的读法，你要是不同意，改 CHANGE_MAP 第 4 节和 PRD §3、§11 对应的两句话即可。

| # | 现在的处理 | 还没人拍板 |
|---|---|---|
| B1 | 保护规则不变：歧义食物显示"需要确认 · 暂不计入"，不给假按钮，不恢复 P-08 | 解除办法，随 M1-3 单独立项 |
| B2 | 改份量是未来功能，PRD 标 [未来]，对应 §11 P1「手动高级编辑」 | 无 |
| B3 | 沿用现有实现，`needs_confirmation` 只在食物项 | 疑似重复（D6）需要餐食级标记时再设计 |
| B4 | 趋势按钮与第一个真实趋势内容（体重）一起上线 | 过渡期的 dock 形态 |
| C19 | 已同步技术设计 v1.1 | — |
| C20 | 已同步技术设计 v1.1 | — |

## 7. 链接与资源检查

方法：扫描全部 Markdown 和 HTML（不含 `docs/evidence/`），检查三类引用：Markdown 链接、HTML 的 `src` / `href`、反引号里像路径的文字；按"所在目录、项目根、`health-ai-app/`、全项目唯一文件名"四种方式解析。

| 检查 | 结果 |
|---|---|
| 清理前基线 | 43 个文件，12 处未解析 |
| 清理后 | 7 处未解析，都是清理前就有的（第 8 节）。清理没有造成新的断链 |
| 已消除 | 5 处：两个 README 里指向旧位置（项目根的 DESIGN.md）的链接，以及随旧文件一起移除的 3 处 |
| 基准文档对已删文件的残留 | PRD V3.4、技术设计 v1.1、DESIGN、IA 规格、VISUAL_SPEC、两个 README 里：0 处 |
| 线框 `wireframes.html` | 用 Chrome 重新渲染，与清理前的 `wireframes-overview.png` sha256 相同 |
| 三页稿 `docs/design/round-4/visual/index.html` | 重新渲染 9 张图，与项目里现有 PNG 逐张相同 |

## 8. 仍存在的过期引用

### 清理前就有的 7 处（清理没有改变它们）

| 文件 | 引用 | 说明 |
|---|---|---|
| GLASS_TECH_EVALUATION.md 第 37 行 | THIRD_PARTY_NOTICES.md | 这个文件在独立的 Glass Lab 项目里，不在本项目 |
| docs/MOONLIGHT_UI_ANDROID_TEST_REPORT.md 第 36 行 | meal-test2.jpg | 手机上的测试图名，历史记录 |
| docs/DESIGN.md 第 177 行 | expo/bundledNativeModules.json | 指 node_modules 里的文件，安装依赖后存在 |
| health-ai-app/M1_1_ANDROID_TEST_REPORT.md 第 96、219 行 | test-photo/meal-test.jpg | 缩写，实际是 evidence/m1-1-device/test-photo/meal-test.jpg，文件存在 |
| health-ai-app/M1_2_ANDROID_TEST_REPORT.md 第 69 行 | 27/44-t10-logcat.txt | 缩写，evidence/m1-2-device/ 里有 27-t10-logcat.txt 和 44-t10-logcat.txt |
| docs/design/round-2/REFERENCE_AND_SKILLS.md 第 20 行 | references/app-screens.md | 指外部 Taste 技能里的文件，不在本项目（清理加的说明使它从第 18 行移到第 20 行） |

### 历史报告里写的旧版本（有意不改）

这些是"当时依据的版本"，改了反而不准。

| 文件 | 写的是 |
|---|---|
| docs/M0_REPORT.md 第 33 行 | 上游 PRD v3.3、TDD v1.0 |
| docs/M1_1_REPORT.md 第 3 行、docs/M1_2_REPORT.md 第 3 行 | 依据 PRD V3.3、技术设计 V1.0 |
| docs/MOONLIGHT_UI_REPORT.md 第 30 行 | DESIGN.md / RN_IMPLEMENTATION.md 更新为 v0.4 |
| docs/MOONLIGHT_UI_ANDROID_TEST_REPORT.md 第 100 行 | 引用 DESIGN.md 的约束 |

PRD V3.3 和技术设计 v1.0 的原文可从 Git 提交 53b65d3 取回；DESIGN v0.4 只在备份里。

## 9. Git 变更摘要

- 没有提交、暂存或 stash。HEAD 仍是 adc39d2。
- `git status` 条目：清理前 280（修改 8、删除 4、未跟踪 268）；清理后 298（修改 9、删除 38、未跟踪 251）。清理后不含本报告自身（它是 1 个新的未跟踪文件）。
- 本次清理造成的变化：
  - 被跟踪文件删除 34 个（旧候选、旧版基线），Git 里仍可取回。
  - 被跟踪文件新增改动 2 个：SCREEN_SPEC.md 和 REFERENCE_AND_SKILLS.md（顶部加保留原因）。
  - 新增未跟踪文件 2 个：`README.md`、技术设计 v1.1。
  - 未跟踪文件减少 20 个（删除）。
- 其他任务留下的未提交工作，原样保留，sha256 核对过：`App.tsx`、`app.json`、`package.json`、`package-lock.json`、`.easignore` 的修改；根目录 DESIGN.md 和三份报告移入 `docs/` 造成的 4 个删除记录；`src/ui/`、`src/features/meals/`、`MoonlightHome.tsx`、`assets/`、各证据目录等未跟踪文件。

## 10. 没有动的东西

React Native 业务代码、SQLite、DeepSeek、任务队列、营养计算、EAS 配置（`eas.json`、`.easignore`、`app.json`）、`.gitignore`、依赖和锁文件、用户数据和密钥、全部真机证据、生产仓库之外的独立 Glass Lab 项目。没有跑 EAS 构建，没有构建 APK。

## 11. 风险与建议

1. ~~证据没进 Git，只存在于这台 Mac 上~~ → 已处理（第 12 节）：用户的提交 R3 已把证据纳入 Git，另在项目外做了独立备份。新的问题是截图和录屏进了 Git，见 `docs/GIT_BASELINE_PLAN.md`。
2. ~~大量工作没提交~~ → 已处理：提交 5e3bc82「R3」包含了全部清理结果、Round 3 / Round 4 设计文件和 0.1.3 的生产代码。
3. **别删、移动或覆盖备份目录。** 清理备份里有 20 个文件只在那里；证据现有两份项目外副本，最新核验见第 13 节。
4. SCREEN_SPEC.md 里的行为规则并入 Round 4 IA 规格后，它就可以删。
5. 三件事留给后面：B1 歧义食物怎么解除、B3 疑似重复的餐食级标记、VISUAL_SPEC 并入 DESIGN v0.6。

## 12. 后续更新（2026-10-28 16:50）

### Glass Lab 独立工程

`/Users/initial512/Desktop/AI健康APP-GlassLab` 是**用户本人主动删除的**，因为实验方案已经放弃。这不是清理事故，也不算数据丢失（本报告旧版第 11 节曾把它写成"找不到了"，已更正）。

| 事项 | 结论 |
|---|---|
| 恢复或重建 Glass Lab | 不做 |
| 继续研究 expo-android-glass-view、react-native-liquid-glass 等候选库 | 不做；也不引入新的玻璃 UI 库 |
| `GLASS_TECH_EVALUATION.md`、`health-ai-app/docs/evidence/glass-lab/` | 保留，作为历史资料 |
| Glass Lab 真机测试 | 不再是 Round 4 设计推进的前置条件 |
| 安卓玻璃参数 | 实施时在现有 expo-blur 上调，以正式页面的真机验收为准 |

### 备份状态

| 备份 | 位置 | 内容 | 核对 |
|---|---|---|---|
| 清理备份 | `/Users/initial512/Desktop/AI健康APP-cleanup-backup-20261028/` | 54 个被删文件 + 12 个改前版本 | 16:50 之后只读重算 sha256：54 + 12 全部一致。没有写入、移动或改动 |
| 证据备份（新） | `/Users/initial512/Desktop/AI健康APP-evidence-backup-20261028/` | `health-ai-app/docs/evidence/` 完整镜像，379 个文件，351.8 MB | `shasum -a 256 -c SHA256SUMS` 379 个全部 OK；源目录 379 个文件 sha256 与备份时相同（原始证据未改动）；376 个已跟踪文件的 Git blob id 与提交一致 |

在这份证据备份之前，证据没有任何独立副本：Git 仓库和证据在同一块硬盘上，没有远程仓库，Time Machine 未配置，桌面没有开 iCloud 同步。两个备份都放在本机，没有上传任何外部服务。

### Git

用户在清理之后提交了 5e3bc82「R3」（16:31），清理的删除、新增和改动都在里面，工作区随后是干净的。审计结果和后续提交方案见 `docs/GIT_BASELINE_PLAN.md`。

## 13. 2026-10-29 证据与备份复核

- Glass Lab 的独立工程由用户主动删除，方案已放弃；第 12 节的处理仍然有效。历史评估报告和真机证据保留，不恢复工程、不研究新玻璃库，真机实验也不是设计前置条件。
- 清理备份只读复核：54 个删除文件和 12 个改前版本均与清单 SHA-256 一致，其中 20 个删除文件原先未被 Git 跟踪。该目录未被修改。
- 原始 `health-ai-app/docs/evidence/` 有 379 个文件，共 351,783,669 字节；原件全部与 2026-10-28 的 SHA-256 清单一致。376 个文件已被 Git 跟踪，3 个是忽略的 `.DS_Store`。
- 旧证据备份 379 个文件均在，其中 378 个与原清单一致；唯一差异是备份副本根目录的 Finder 元数据 `evidence/.DS_Store`。旧备份未作修复或覆盖；第 12 节的“全部 OK”是当时的记录，不代表本次复核结果。
- 新建独立完整备份：`/Users/initial512/Desktop/AI健康APP-evidence-verified-20261029-194917/`。379 / 379 文件逐个与原件 SHA-256 一致，清单为该目录的 `SHA256SUMS`。没有修改原始证据，也没有上传任何资料。
- 三个备份都在本机，不能防范同一设备或硬盘故障；均应保留，不删除、移动或覆盖。证据可能包含私人信息，不能直接推送远程。

</details>
