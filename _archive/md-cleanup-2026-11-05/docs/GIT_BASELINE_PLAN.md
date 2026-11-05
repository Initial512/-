# Git 基线审计与提交方案

## 2026-10-29 复核：当前准备提交清单

本节覆盖下面的历史快照与旧提交命令；下方 A1–A6 和标签已经完成，不应重复执行。当前分支 `round4/wave1`，HEAD `584be59`；`master` 为 `20f18f8`，无远程，暂存区为空。原有工作区修改是 `GLASS_TECH_EVALUATION.md` 和 `PROJECT_PROGRESS.md`，本轮保留其内容。未发现未跟踪的生产代码。执行前仍需再次核对 `git status` 和逐文件 diff。

建议按内容分组、经用户确认后逐路径暂存；以下是准备审阅清单，不是已暂存内容：

1. **清理与证据记录**：`README.md`、`docs/PROJECT_CLEANUP_REPORT.md`、`docs/GIT_BASELINE_PLAN.md`；记载旧备份 `.DS_Store` 差异、新备份与本次校验，不包含证据文件。
2. **进度及历史评估**：`PROJECT_PROGRESS.md`、`GLASS_TECH_EVALUATION.md`。这两个文件本轮开始前已有未提交修改，尤其后者包含大面积格式变更，需由用户逐项确认是否提交、如何分组。
3. **第一批交付说明**：`docs/design/round-4/visual/BATCH-1.md`，仅补充设计时点与当前 Wave 1 状态的区别；原已确认画面不改。
4. **忽略规则（另议）**：根 `.gitignore` 的 Kiro 设置及未来证据媒体规则仍未改，沿用既有待确认决定；本轮不自动提交。建议明确覆盖截图、录屏、APK 和其他私密证据，并避免误忽略必须跟踪的小型、脱敏验收清单；在独立备份流程可持续后启用。

排除：两个原有项目外备份及新证据备份、`.DS_Store`、`.kiro/settings/`、`node_modules/`、生成的 `renders/b[0-9]-*.png`、新真机媒体、密钥、证书、数据库、用户照片和安装包。`.gitignore` 不能排除已经跟踪的文件：当前证据有 376 个已跟踪文件，大量历史截图和录屏已进入本地 Git 历史；未来推远程前必须先审查隐私和历史，不能以新增忽略规则当作已移除。Kiro 规则目前只在本机 exclude；新证据媒体未被仓库规则普遍忽略。

核验：`v0.1.3-moonlight` → `5e3bc82`，历史构建清单 46 / 46 个输入的 SHA-256 与该标签一致；当前 `round4/wave1` 是后续 0.2.0 源码，不能描述为 0.1.3 构建。Round 4 目录 30 个文件已跟踪，四批 HTML、规范、资源、审计与冻结文件在 Git，分批渲染图有意忽略。实际运行 `scan-secrets.js` 扫描 294 个文件未发现疑似真实 DeepSeek Key；这不等于对截图和所有个人数据完成隐私审查。常见密钥、数据库和安装包规则存在，已跟踪敏感扩展名扫描无命中。当前基准中对已删除旧版文档的检索未发现有效依赖；历史报告引用旧版本保留为历史记录。

已有 8 个标签，包括 `v0.1.3-moonlight`、四个分批批准标签及 `design-round4-frozen`；无需重复打标签。Wave 1 尚未构建和真机验收，不建议创建暗示发布或验收完成的版本标签。没有执行 add、commit、reset、clean、rebase 或 push。

2026-10-28 · 状态：**已执行 T1、A1、T2、A2（2026-10-29，用户确认后）**。提交 B（`.gitignore` 的 Kiro 设置和证据媒体规则）仍未做，需要你另外确认。下面第 7 节是原方案，执行时的差异见第 0 节。

## 0. 执行记录（2026-10-29）

| 步骤 | 结果 |
|---|---|
| 核对 | 执行前看了 `git diff --stat`；对新增行查了 Key、Authorization、Bearer、私钥：没有命中（只有本文第 4 节对假 Key 的说明）；46 个构建输入再次与 `moonlight-archive-check.json` 比对：46 / 46 一致 |
| T1 | `v0.1.3-moonlight` → `5e3bc82` |
| A1 | `4e821ab` docs：11 个文件，按第 7 节清单逐个路径 `git add` |
| T2 | `design-round4-approved-2026-10-28` → `4e821ab` |
| A2 | `3c4c955` design：第一批已确认（7 个文件），不含 `renders/b1-*.png`；标签 `design-round4-batch1-approved` → `3c4c955` |
| 差异 | ① `VISUAL_SPEC.md` 在 A1 里只带 Glass Lab 那一句；第一批组件（第 12 节）随 A2 提交。② 按你「生成型 PNG 尽量不进 Git」的要求，A2 不放 `b1-*.png`，新增 `docs/design/round-4/visual/.gitignore` 忽略 `renders/b[0-9]-*.png`；稿件源文件、CSS、两张素材图都在 Git 里，`sh render.sh batch-1` 可以重新出图。③ 已跟踪的 `board-main.png`（脚注改了一句）随 A1 更新了一次，约 2.2 MB；以后已确认的图不再变 |
| A3 | 第二批已确认（2026-10-29）：源文件和相关文档单独一次提交，不含 `renders/b2-*.png`；标签 `design-round4-batch2-approved` |
| A4 | 第三批已确认（2026-10-29）：源文件和相关文档单独一次提交，不含 `renders/b3-*.png`；标签 `design-round4-batch3-approved` |
| A5 | 第四批已确认（2026-10-29）：源文件、`VISUAL_SPEC.md` v1.4 和 31 屏审计单独一次提交，不含 `renders/b4-*.png`；标签 `design-round4-batch4-approved` |
| A6 | 设计冻结（2026-10-29 确认）：`DESIGN_FREEZE.md`、实施计划、PRD V3.4.1、技术设计、IA v0.3、DESIGN v0.6、VISUAL_SPEC v1.5、审计 v1.1、CHANGE_MAP、M4 文案；不含渲染图；标签 `design-round4-frozen` |
| 没做 | 没有 `git add -A` / `.`，没有 push、reset、clean、rebase、amend，没有改写历史；没有远程仓库 |

## 1. 现状

| 项 | 结果 |
|---|---|
| 分支 | `master`，只有这一个分支 |
| HEAD | `5e3bc82`「R3」，用户 2026-10-28 16:31 提交 |
| 远程仓库 | 没有 |
| 标签 | `m0-baseline-2026-10-27` → `629a36f` |
| 历史 | `53b65d3 m0` → … → `adc39d2 m2` → `5e3bc82 R3`，共 11 个提交 |
| R3 的内容 | 293 项变化：新增 246、删除 32、修改 9、改名 6；新增内容 287.5 MB |
| `.git` 大小 | 270 MB；`git fsck` 通过 |
| R3 之后 | 本轮开始前工作区是干净的。本轮的改动见第 7 节，全部是文档和设计稿 |

R3 已经包含：2026-10-28 的清理结果（删除和新增）、Round 3 / Round 4 全部设计文件、0.1.3 的生产代码（`App.tsx`、`src/ui/`、`src/features/meals/`、`MoonlightHome.tsx`、`assets/`、新测试）、移入 `docs/` 的报告，以及全部真机证据。

## 2. 已跟踪文件分类（HEAD，493 个）

| 类别 | 数量 | 体积 |
|---|---|---|
| 生产代码与资源（`src/`、`App.tsx`、`index.ts`、`assets/`） | 40 | 1.7 MB |
| 构建与依赖配置（`app.json`、`eas.json`、`package*.json`、`tsconfig.json`、`eslint.config.js`、工程内忽略规则） | 8 | 0.4 MB |
| 工程脚本（`scripts/scan-secrets.js`） | 1 | <0.1 MB |
| 自动化测试（`__tests__/`） | 9 | 0.1 MB |
| 当前设计 Round 4 | 19 | 14.9 MB |
| 设计历史参考与设计系统（Round 2 / 3 保留项、`docs/DESIGN.md`） | 19 | 10.7 MB |
| 测试证据（真机截图、录屏、日志、XML） | 376 | 351.8 MB |
| 文档与报告 | 18 | 0.2 MB |
| 根配置（`.gitignore`、`.easignore`、空的 `package-lock.json`） | 3 | <0.1 MB |

Round 4 的 19 个文件全部已跟踪。

## 3. 0.1.3 构建对应的源码

| 核对 | 结果 |
|---|---|
| 构建时的清单 | `health-ai-app/docs/evidence/moonlight-archive-check.json`：46 个生产输入的 SHA-256；当时缺失 0、不一致 0、敏感路径 0、业务文件改动 0 |
| HEAD `5e3bc82` 与清单 | 46 个全部一致；清单之外没有新的生产输入 |
| EAS 构建 | `abcef90a`，0.1.3（4），`com.aihealth.mvp`，profile `preview` |
| EAS 记录的提交 | `adc39d2`，因为当时是从未提交的工作区构建的 |

结论：**`5e3bc82` 就是 0.1.3 的源码。** 建议给它打标签（第 6 节 T1），以后不用再依赖文件清单来证明。

## 4. 敏感内容与大文件

| 检查 | 结果 |
|---|---|
| 疑似 DeepSeek Key | 3 个测试文件里有 `sk-test…`、`sk-newkey…`、`sk-replaced…`：都是 `scan-secrets.js` 白名单里的假 Key（32 位，只有 5–8 种字符）。没有真 Key |
| Authorization 头 | 未发现 |
| 密钥、证书、数据库、安装包（.env、.pem、.key、.keystore、.jks、credentials.json、.sqlite、.db、.apk、.aab） | 一个都没有被跟踪 |
| `.DS_Store` | 被 `.gitignore` 忽略，没有被跟踪 |
| `.kiro/settings/` | 只被 `.git/info/exclude` 排除。这个规则只在本机生效，换一台电脑克隆就失效 |
| 媒体文件 | 180 个、250.1 MB。其中证据截图和录屏 158 个、223.2 MB（含 4 段 mp4，18.2 MB）；设计图 21 个、25.4 MB |
| 证据里的个人内容 | 截图和日志可能含设备信息和个人生活内容。项目规则写着「勿直接发布或上传到 EAS/Git」 |
| EAS 上传 | `.easignore` 排除了 `**/docs/evidence/` 和 `/docs/`，构建上传不包含证据和设计稿 |

**风险**：证据已经在本地 Git 历史里了。只要不推到远程仓库，就不会外泄。将来如果要推到远程，要先决定怎么处理这批历史（第 8 节）。

## 5. 忽略规则检查与建议

现有根 `.gitignore` 已覆盖：密钥与证书、安装包、数据库、照片 / 备份 / 导出目录、`node_modules/`、`.expo/`、`.DS_Store`、`.screenshots/`。

建议补两条（需要你确认，未改）：

```gitignore
# 本机 Kiro 设置，不进仓库（现在只写在 .git/info/exclude，换机器就失效）
/.kiro/settings/

# 以后新增的真机截图和录屏不进 Git，只留在本机证据目录和项目外备份。
# 已跟踪的文件不受影响。
/health-ai-app/docs/evidence/**/*.png
/health-ai-app/docs/evidence/**/*.jpg
/health-ai-app/docs/evidence/**/*.mp4
```

第二条的代价：以后每次真机测试的截图都要手动加进项目外备份，验收报告里引用的截图在 Git 里看不到。

## 6. 已废弃文档的引用

| 范围 | 结果 |
|---|---|
| 当前基准文档（PRD V3.4、技术设计 v1.1、DESIGN v0.5、IA 规格 v0.2、VISUAL_SPEC、两个 README、PROJECT_PROGRESS） | 0 处引用已删除的文件 |
| 历史报告（M0、M1-1、M1-2、月白 UI 报告） | 写着当时依据的 PRD V3.3 / DESIGN v0.4，是历史事实，有意不改（清理报告第 8 节） |
| Glass Lab | 已全部改为"历史资料、方案已放弃" |

## 7. 提交方案（建议，未执行）

规则：每次只用明确的路径 `git add <路径…>`，不用 `git add -A` 或 `git add .`；每次提交前先看 `git diff --cached --stat`。

**排除，不提交**：`.DS_Store`（14 个，已忽略）、`.kiro/`、`node_modules/`、两个项目外备份目录（不在仓库里，也不要移进来）。本轮之后没有未跟踪的证据。

### 提交 A1 · docs：清理收尾、Glass Lab 状态更正、Git 方案、项目进度

| 文件 | 改动 |
|---|---|
| `README.md` | 两个备份的位置；Glass Lab 改为历史资料 |
| `PROJECT_PROGRESS.md` | 2026-10-28 状态一览；Glass Lab 放弃；0.1.3 源码已核对；计划更新 |
| `GLASS_TECH_EVALUATION.md` | 顶部加历史资料说明，正文不改 |
| `docs/PROJECT_CLEANUP_REPORT.md` | Glass Lab 改为用户主动删除；新增第 12 节（备份核对、Git 情况） |
| `docs/GIT_BASELINE_PLAN.md` | 本文件（新增） |
| `docs/design/README.md` | 去掉"等 Glass Lab"；列出第一批 |
| `docs/design/SCREEN_SPEC.md` | 保留原因更新（建档规则已并入第一批） |
| `docs/design/round-4/IA_INTERACTION_SPEC.md` | §8 记录分批进度 |
| `docs/design/round-4/visual/VISUAL_SPEC.md` | 安卓模糊参数不再等 Glass Lab |
| `docs/design/round-4/visual/index.html`、`docs/design/round-4/visual/renders/board-main.png` | 已确认展板的脚注改一句（Glass Lab），画面其余部分不变；其余 8 张已确认图与提交版本逐字节相同 |

### 提交 A2 · design：Round 4 第一批高保真稿（待确认）

| 文件 | 改动 |
|---|---|
| `docs/design/round-4/visual/batch-1.html`、`BATCH-1.md` | 新增：第一批稿件和说明 |
| `docs/design/round-4/visual/moonlight.css` | 末尾新增第一批组件（只加新类名，已确认三页的渲染不变） |
| `docs/design/round-4/visual/render.sh` | 改成按页面集合出图：`all` / `index` / `batch-1` |
| `docs/design/round-4/visual/renders/b1-*.png` | 新增 14 张（3 张总览 + 11 张单屏），约 15 MB |

如果你不想让 PNG 进 Git：去掉 `renders/b1-*.png`，用 `sh render.sh batch-1` 随时重新生成（同一台 Mac 上出图逐字节相同）。

### 提交 B · chore：忽略规则（可选）

只在你同意第 5 节后才做：只改根 `.gitignore`。

### 标签

| 标签 | 指向 | 说明 |
|---|---|---|
| T1 `v0.1.3-moonlight` | `5e3bc82` | Android 0.1.3（4）源码；EAS 构建 abcef90a；46 个构建输入 SHA-256 与 moonlight-archive-check.json 一致；EAS 记录的 adc39d2 是当时未提交的工作区 |
| T2 `design-round4-approved-2026-10-28` | 提交 A1 | Round 4 结构、三页高保真稿和视觉规范已确认，文档状态一致 |
| 以后 | 每批确认后 | 例如 `design-round4-batch1-approved` |

### 建议顺序和命令（确认后再执行）

```sh
cd /Users/initial512/Desktop/AI健康APP

# 1. 先给 0.1.3 源码打标签（不改任何文件）
git tag -a v0.1.3-moonlight 5e3bc82 -m "Android 0.1.3 (4) source; EAS build abcef90a; 46 build inputs match moonlight-archive-check.json"

# 2. 提交 A1
git add README.md PROJECT_PROGRESS.md GLASS_TECH_EVALUATION.md docs/PROJECT_CLEANUP_REPORT.md docs/GIT_BASELINE_PLAN.md \
  docs/design/README.md docs/design/SCREEN_SPEC.md docs/design/round-4/IA_INTERACTION_SPEC.md \
  docs/design/round-4/visual/VISUAL_SPEC.md docs/design/round-4/visual/index.html docs/design/round-4/visual/renders/board-main.png
git diff --cached --stat
git commit -m "docs: finish cleanup records, mark Glass Lab abandoned, add git baseline plan"
git tag -a design-round4-approved-2026-10-28 -m "Round 4 structure, three hi-fi pages and visual spec approved"

# 3. 提交 A2
git add docs/design/round-4/visual/batch-1.html docs/design/round-4/visual/BATCH-1.md \
  docs/design/round-4/visual/moonlight.css docs/design/round-4/visual/render.sh docs/design/round-4/visual/renders/b1-*.png
git diff --cached --stat
git commit -m "design: add Round 4 batch 1 hi-fi drafts (first use + Me), pending review"

# 4.（可选）提交 B：先按第 5 节改 .gitignore，再
git add .gitignore && git commit -m "chore: ignore local Kiro settings and new evidence media"
```

## 8. 证据大文件怎么处理

| 选项 | 做法 | 影响 | 建议 |
|---|---|---|---|
| 1 保持现状 | 不动历史 | `.git` 270 MB；本机用没问题；不能推到公开远程 | 现在就这样 |
| 2 不再新增 | 加第 5 节的忽略规则 | 历史不变；以后的截图和录屏只留本机和备份 | 推荐，和选项 1 一起用 |
| 3 改写历史 | 用 `git filter-repo` 从历史里删掉证据媒体，或迁到 Git LFS | 所有提交号都会变（包括 5e3bc82 和标签）；要强制推送；不能撤销 | 只在真要推到远程前考虑，需要你单独授权 |

注意：R3 之前（`adc39d2`），M0–M1-2 的证据截图就已经有 58 个、30.6 MB 在 Git 里了；R3 又加了 100 个、约 193 MB。所以选项 3 牵涉的不只是 R3。

## 9. 风险

1. 没有远程仓库，也没有 Time Machine。Git 历史、证据和两份项目外备份都在同一块硬盘上。硬盘坏了就都没了。要不要另找一块外接硬盘再拷一份，由你决定；我没有把任何东西上传到外部服务。
2. 两个备份目录（`/Users/initial512/Desktop/AI健康APP-cleanup-backup-20261028/`、`/Users/initial512/Desktop/AI健康APP-evidence-backup-20261028/`）在仓库外面，任何 git 操作都碰不到它们。不要把它们移进仓库。
3. `5e3bc82` 是一个很大的混合提交（代码、设计、证据、清理一起）。不建议为了拆分而改写它：它已经能准确对应 0.1.3，打标签就够了。
