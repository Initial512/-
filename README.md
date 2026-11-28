# 轻食记｜AI 健康管理 App

轻食记帮助用户记录日常饮食并查看参考营养估算。用户可通过拍照或相册记录餐食，并使用 AI 食谱推荐。托管测试模式经香港服务发起请求，正式 BYOK 模式使用用户自己的 DeepSeek API Key。识别结果是参考估算，不是实测摄入、医疗诊断或处方。

## 项目文档

| 主题 | 权威文档 |
|---|---|
| 当前工程进度、验证和工作区 | [项目进度与交接](项目进度与交接.md) |
| 当前产品版本、功能边界、构建与发布限制 | [产品基线](docs/reports/PRODUCT_BASELINE.md) |
| 产品需求基准 | [MVP PRD](AI健康管理App_MVP1.0_完整PRD_v3.4.md) |
| 技术设计基准 | [MVP 技术设计](AI健康管理App_MVP1.0_技术设计_v1.1.md) |
| 当前界面规则 | [设计约束](docs/DESIGN.md) |
| 代码审查标准与流程 | [代码审查](docs/CODE_REVIEW.md) |
| 营养目标计算 | [营养方法与边界](health-ai-app/docs/nutrition-method.md) |
| 架构与数据历史、验收证据索引 | [项目历史总结](docs/reports/PROJECT_HISTORY_SUMMARY.md) |
| 后端迁移与香港验收历史 | [后端迁移历史](docs/reports/BACKEND_MIGRATION_HISTORY.md) |
| 报告目录与维护规则 | [报告索引](docs/reports/REPORT_INDEX.md) |

PRD 与技术设计是方案基准，不代表其中每项规划都已实现。实现状态只按源码和产品基线判断。

## 工程结构

- `health-ai-app/App.tsx` 负责应用装配与启动；业务编排位于 application，纯规则位于 domain，平台和数据库实现位于 infrastructure，界面位于 features 与 ui。
- health-ai-app/src/infrastructure/persistence/migrations.ts 保存 SQLite schema 的追加式迁移。
- health-ai-app/modules/photo-temp 是 Android 照片暂存原生模块；正式餐食照片位于应用私有目录。
- health-ai-app/__tests__ 与 health-ai-app/modules 中包含 Node/Jest 和 Android 原生测试。

架构演进和边界以项目历史总结为准；当前实际行为以源码为准。

## 本地开发

在仓库根目录执行：

    cd health-ai-app
    npm ci
    npm run verify
    npm run start

start 使用 Expo development client；Expo Go 不能替代相机、SecureStore、SQLite、PhotoTempStore 等原生能力。执行 Android 编译或 prebuild 前，应先核对本机生成的 android 目录及其配置。

## 验证

health-ai-app/package.json 提供 typecheck、lint、Node、Jest/RNTL、密钥扫描、架构守卫、生产 Metro Bundle 检查和 npm run verify。当前最后一次验证结果见 [项目进度与交接](项目进度与交接.md)。自动化测试使用测试 SQLite、文件和 Mock 请求；不能代替 Android 系统 UI、真实照片成像、正式签名或真实旧库升级验收。

## Android 内部构建

内部 APK 的批准流程、当前产物和签名状态见 [产品基线](docs/reports/PRODUCT_BASELINE.md) 与 [APK 产物索引](docs/reports/ANDROID_APK_INDEX.md)；历次构建和真机证据见 [Android 构建与验收历史](docs/reports/ANDROID_RELEASE_HISTORY.md)。本地 EAS 构建与 EAS 云构建不是同一流程。不得把 debug 签名推断为正式签名；不得仅凭文件名判断包名、版本、ABI、证书或源码输入。生产 profile、正式凭据及升级兼容性需要独立发布验收。

## 隐私与费用边界

用户明确授权识别或发送食谱问题后，必要请求内容会发送给 DeepSeek；托管模式与 BYOK 都可能产生第三方数据处理和费用。BYOK Key 保存在 SecureStore，不应写入业务 SQLite、日志或 Git。SQLite 和照片位于本机，不代表已加密或具备完整备份。未发送的请求、明确失败和送达不确定必须分别处理；送达不确定不自动重发。AI 食谱对话只保留当前运行时会话，不新增聊天持久化或云同步。
