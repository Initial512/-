# 轻食记 0.4.0 发布集成记录（构建阶段）

> 本文主体保留 2026-11-24 构建阶段及随后发布准备的历史结论，其中“尚未部署”“数据库 `0011`”“发布前阻断项”均指当时状态。2026-11-25 后续发布集成基线为 HEAD `3778bff`、香港数据库 `0013`，继续使用既有 vc51 APK；最终验收见 [0.4.0 最终功能验收与内部发布记录](QINGSHI_0.4.0_FINAL_ACCEPTANCE.md)。

日期：2026-11-24（Asia/Shanghai）。功能代码基线：`7e3c1ab41be230b4b749512b1fa1abffe87053bd`。PostgreSQL 专项随后独立提交为 `575a4b9`，不改动运行时代码。

## APK 与版本

- 版本：`0.4.0`，versionCode `51`；未发现更高版本号。
- 产物：`health-ai-app/artifacts/qingshiji-0.4.0-vc51-hosted-internal.apk`。
- SHA-256：`37a49d9d6b9716a2592d6c2a6723b7c15e9218e52588d95ff96a1bbdda66763a`。
- 使用本机已有 EAS CLI 的 `hosted-internal --local` 流程和原有签名，在本机 Gradle 构建；没有使用云构建。
- `verify:apk`、ZIP 完整性及 `apksigner` 通过；包名 `com.aihealth.mvp`，仅 `arm64-v8a`，内嵌功能基线 `7e3c1ab`。
- 新 APK 与测试机旧 `0.3.31 (50)` 的证书 SHA-256 均为 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`。
- 版本一致性定向测试 21 项通过；已通过的前端、后端全量测试没有在本阶段重复运行。

## 测试机结果

设备：Redmi K60（`23013RK75C`）。执行 `adb install -r` 成功，未卸载应用、未清除数据。`firstInstallTime` 保持 `2026-11-12 22:08:03`，数据目录保持 `/data/user/0/com.aihealth.mvp`，版本更新为 `0.4.0 (51)`。

| 项目 | 结果 |
| --- | --- |
| 冷启动及登录 UI | 冷启动成功，登录按钮、邮箱、密码及协议勾选 UI 正常显示。 |
| 会话恢复 | 升级后冷启动显示登录页，未恢复原登录状态；不能宣称启动登录通过。未读取或伪造机主凭据。 |
| 健康建档、历史记录 | 未完成：需要机主重新登录；当前香港后端尚未部署 0.4.0。没有改写机主档案或餐食。 |
| SQLite v15 | 定向迁移测试已在此前全量回归通过；本 release 包非 debuggable，且未进入机主数据集，未取得该机真实数据库 v15 运行时证据。 |
| 离线使用 | 飞行模式下冷启动和登录 UI 正常，无应用崩溃；登录后的离线档案/历史仍受上述凭据阻断。测试后已恢复网络。 |

## 合成照片 EXIF/GPS

在独立包 `com.aihealth.mvp.exifvalidation` 中使用与 0.4.0 相同来源的真实 `prepareImageForUpload` 原生路径。测试包无账号、无 AI、无网络权限；只处理合成照片，不读取机主照片。

- 输入：2400×1800、156835 bytes，5 个 EXIF 字段及 GPS IFD（合成 `N31°13′ E114°10′`）。
- 输出：1280×960 JPEG、25393 bytes，EXIF 字段 0、GPS IFD 空、无 APP1（EXIF/XMP）段；仅保留 JFIF 与 ICC 色彩配置。
- 输出 SHA-256：`ba7a05d933f0e543e1a02eec744dddafdd31b9595a7dfeed5fd630616a75ee1a`。
- 原始输出：`docs/reports/synthetic-gps-output.jpg`；解码结果：`docs/reports/evidence/qingshi-040-exif-result.json`。

## PostgreSQL 与香港准备

隔离 PostgreSQL 17.12 全量专项 **423 passed、0 failed、0 skipped**。云同步、账号定期清理、多用户额度隔离、认证撤销、队列与预算并发、`0012 → 0013 → 0012 → 0013` 迁移及新增索引执行计划通过。详见 `docs/reports/QINGSHI_0.4.0_POSTGRESQL.md`。

香港部署材料见 `backend/ops/hk/RELEASE_0.4.0.md`。已明确 Alembic 单头 `0013`、API 专用健康同步密钥挂载、常驻 `account-maintenance`、固定镜像 digest 与回滚边界。生产镜像 digest、现场只读基线、健康密钥及备份恢复证据、官方 Compose/容器回滚演练仍是发布前阻断项。

未部署香港、未执行生产数据库迁移、未开启真实 AI、未 Push。历史 ¥2.20 `unknown` 保持原状。工作区既有的 `.claude/launch.json` 删除及无关未跟踪审查/性能文件未纳入本轮提交。
