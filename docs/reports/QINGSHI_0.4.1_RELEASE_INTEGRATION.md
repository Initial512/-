# 轻食记 0.4.1 发布集成验收

2026-11-25（Asia/Shanghai）。性能开发以 `ab35cc7` 收口，Android APK 与香港后端候选均以 `98dbf8c2365bb8eb60dd1933d648f1f5b36cb8d5` 为功能基线。签名 APK、隔离 PostgreSQL 和桌面跨端恢复已验收，Android 真机验收待设备连接。

## Android 候选 APK

- [qingshiji-0.4.1-vc52-hosted-internal.apk](../../health-ai-app/artifacts/qingshiji-0.4.1-vc52-hosted-internal.apk)，35,908,960 bytes。SHA-256 为 `f2142e7def1fa4de3ecb5beaeb2d9e851e4783e4c39a9202fb0d527fc18c4dac`。
- EAS `hosted-internal --local` 在本机完成 `assembleRelease`，沿用 Expo 保存的发行签名。`apksigner` 验证 APK Signature Scheme v2 有效，单签名证书 SHA-256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，与 0.4.0 / 51 一致。[本地构建日志](../../health-ai-app/artifacts/qingshiji-0.4.1-vc52-build.log)
- `verify:apk`、`aapt2` 和 ZIP 完整性通过。确认版本为 `0.4.1 / 52`，包名 `com.aihealth.mvp`，仅 `arm64-v8a`，内嵌 `hosted-internal` 及上述提交号，`allowBackup=false`，无 `sharedUserId`。

## PostgreSQL 与同账号恢复

- 隔离 PostgreSQL 17.4 全量后端 430 通过。`0013 → 0014`、重复升级、降级重升及两个迁移点的备份恢复通过。注销专项中，2,000 条终态历史清理耗时 42.156 ms，未申请全局 `ai_control` 锁，另一账号 40 个 Mock AI 任务全部成功。新增索引均命中，发送额度实际执行 2 条 SQL。20/50 条新 Push 分别执行 147/357 条 SQL，两种重放均为 6 条。8 账号并发同步完成 400 条实体。[PostgreSQL 详细实测](QINGSHI_0.4.1_POSTGRESQL.md)
- `f4c5ea1` 的客户端定向回归 29 项通过。补充联通验收用两套设备会话、空白 Node/SQLite 客户端和独立 PostgreSQL `0014`，通过真实本地 HTTPS 恢复同一合成账号。Bootstrap 分页 `50/3`，增量 Pull 分页 `50/2`。两次在后页响应到达后模拟丢失，持久化游标分别停在 `0` 和 `53`。重试后 53 条营养计划、1 条历史餐食及 49 条体重记录全部对齐，游标最终为 `105`。验证了父子引用、历史版本和二次同步幂等性，恢复端零回写。桌面 SQLite 实测 `FULL`、`secure_delete=ON`、`foreign_keys=ON`，外键检查零违规。[联通实测证据](evidence/qingshi-041-postgresql/same-account-recovery.json)

## 真机与香港生产准备

- `adb devices -l` 返回空列表。设备连接后待验收原生文件 SHA-256 一致性、EXIF/GPS 清除、照片并发和异常恢复、同步性能、Profiler 及同账号完整恢复。候选 APK 指向香港托管服务，真机同步场景须使用隔离测试包或隔离服务及合成账号。
- 香港 `linux/amd64` OCI 候选已归档，隔离导入验证了运行 UID `10001` 和 Alembic 单头 `0014`。已校验升级及 0.4.0 应用回滚的 Compose 配置。生产批准镜像引用、现场备份及隔离恢复、正式迁移留待获批窗口。此次无香港生产部署、生产数据库迁移、真实 AI 调用、机主健康数据上传或删除、历史 ¥2.20 `unknown` 改动及 Push。[香港候选、备份与回滚手册](../../backend/ops/hk/RELEASE_0.4.1.md)
