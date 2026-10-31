# AI 健康管理 App

拍照识别食物，估算营养和热量的健康管理 App。Android 优先，Expo SDK 58 + React Native 0.88。识别用用户自己的 DeepSeek Key，数据都存在本机。

整理日期：2026-10-28（Round 4 设计已确认；文件已清理，见 `docs/PROJECT_CLEANUP_REPORT.md`）

## 现在以哪些文件为准

| 内容 | 文件 | 状态 |
|---|---|---|
| 产品需求 | `AI健康管理App_MVP1.0_完整PRD_v3.4.md` | 当前基准 |
| 技术设计 | `AI健康管理App_MVP1.0_技术设计_v1.1.md` | 当前基准，已同步 Round 4 |
| 页面结构与交互 | `docs/design/round-4/IA_INTERACTION_SPEC.md`（v0.3）、`docs/design/round-4/wireframes.html`（31 屏，可点击） | 已确认并冻结 |
| 设计系统 | `docs/DESIGN.md`（v0.6） | 当前基准 |
| 月白视觉统一规范 | `docs/design/round-4/visual/VISUAL_SPEC.md`（v1.5） | 已确认并冻结 |
| 三页高保真稿 | `docs/design/round-4/visual/index.html`、`renders/` | 已确认（approved） |
| 冲突对照与决策追溯 | `docs/design/round-4/CHANGE_MAP.md` | 历史依据，保留 |
| 进度与交接 | `PROJECT_PROGRESS.md` | 当前 |

设计入口只有一个：`docs/design/README.md`。

## 目录

```text
AI健康APP/
├─ README.md                      本文件
├─ AI健康管理App_MVP1.0_完整PRD_v3.4.md
├─ AI健康管理App_MVP1.0_技术设计_v1.1.md
├─ PROJECT_PROGRESS.md            进度与交接记录
├─ GLASS_TECH_EVALUATION.md       玻璃材质专项评估（历史资料：Glass Lab 方案已放弃）
├─ docs/
│  ├─ DESIGN.md                   设计系统 v0.5
│  ├─ design/                     设计入口：round-4 当前，round-2/3 为历史参考
│  ├─ ui-implementation/          0.1.3 月白 UI 的源码复核与验收单
│  ├─ M0_REPORT.md  M1_1_REPORT.md  M1_2_REPORT.md
│  ├─ MOONLIGHT_UI_REPORT.md  MOONLIGHT_UI_ANDROID_TEST_REPORT.md
│  └─ PROJECT_CLEANUP_REPORT.md   清理记录
└─ health-ai-app/                 React Native 工程
   ├─ src/  App.tsx  __tests__/
   └─ docs/evidence/              真机验收证据与构建记录
```

## 打开设计稿

- 可点击线框：用浏览器打开 `docs/design/round-4/wireframes.html`。
- 三页高保真稿：打开 `docs/design/round-4/visual/index.html`。加 `?board=states` 看关键状态，加 `?only=home` 看单屏。
- 第一批首次使用与个人中心：打开 `docs/design/round-4/visual/batch-1.html`，用 `?board=mine` 或 `?board=states` 查看其他展板；出稿时的功能标注与当前代码状态的区别见 `BATCH-1.md`。
- 重新出图：`sh docs/design/round-4/visual/render.sh`（用本机 Chrome 无头模式，只读本地文件）。

## 验证证据

- `health-ai-app/docs/evidence/`：M0、M1-1、M1-2、月白 0.1.3 的真机截图、日志和构建记录。不要删。
- `health-ai-app/docs/evidence/glass-lab/`：Glass Lab 的真机原始数据。方案已放弃，独立工程已由用户删除，这里只作历史资料。
- 证据的最新独立备份（项目外，379 / 379 文件 SHA-256 校验通过）：`/Users/initial512/Desktop/AI健康APP-evidence-verified-20261029-194917/`。旧备份仍保留，复核差异见清理报告第 13 节。

## 开发

在 `health-ai-app/` 里：`npm run verify`（类型检查、lint、测试、密钥扫描）。Android 用 EAS 云构建（`npm run build:apk:android`），不在本机装 Android Studio。

## 底线

- 未知值显示「待估算」，不当作 0。AI 估算要标明来源和不确定性。
- API Key 不进数据库、日志或备份。测试不接真实 DeepSeek Key，也不接生产 SQLite。
- 不把 GPL / AGPL 项目的源码直接放进正式 App。
- `needs_confirmation`（需要确认 · 暂不计入）的保护规则不能删，也不能绕过。

## 清理与恢复

项目外有清理备份和两份证据备份，都只在本机，都不要删除、移动或覆盖：

- 清理备份：`/Users/initial512/Desktop/AI健康APP-cleanup-backup-20261028/`。2026-10-28 清理删掉的 54 个文件原样副本（路径与项目内一致）、sha256 清单和恢复脚本，用法见该目录里的 RESTORE.md。其中 20 个文件只存在于这里。
- 旧证据备份：`/Users/initial512/Desktop/AI健康APP-evidence-backup-20261028/`。2026-10-29 复核时仅备份中的根 `.DS_Store` 与旧清单不一致，其余 378 个文件一致。
- 新证据备份：`/Users/initial512/Desktop/AI健康APP-evidence-verified-20261029-194917/`。379 个文件全部与原件 SHA-256 一致，清单为该目录里的 `SHA256SUMS`。
