# C2-3-2c Android 照片生命周期实施与验收

日期为 2026-11-07（Asia/Shanghai）。状态为**已提交实现，部分验收仍待完成**。

## 工作区与交付

- 分支为 `spike/c2-3-2b2-android-camera`。开始时 HEAD 为 `8590f9e88046d597992624c7b9a1be107ec5ac80`，其中包含 `b802b82` 和 `8590f9e`。初始暂存区及已跟踪工作区干净，既有未跟踪文档均保留。
- 实施提交为 `bbab42f6a9e56bc06a3f496020ba7f061ee96fc8`。独立报告保留在工作区。
- 实施期间工作区另出现 `health-ai-app/assets/moonlight-background.png` 的删除，留在工作区，未纳入本次提交。
- 真机正式内测包 `com.aihealth.mvp` 和本次隔离调试包 `com.aihealth.mvp.dev` 分别安装。调试工程原有生成资源是蓝叶图标。使用当前 Expo 资产在临时目录生成调试资源覆盖层，核对打包的 adaptive foreground 与生成结果逐字节一致，随后更新隔离包。

## Android 照片链路

- Camera 使用 Expo SDK 58 的 `takePictureAsync({pictureRef:true})`，原生保存完成后由 JS 释放引用。图片处理沿用 Expo ImageManipulator 的解码与缩放，Android 的 `renderAsync` 输出交给 `saveImageRef`。ImageRef 与处理 Context 均由 JS 在 finally 中释放。主图、缩略图和上传 JPEG 沿用 2048 / 320 / 1280 的长边上限及现有压缩配置。
- Kotlin 的 `PictureRef` 和 `ImageRef` 都是 `SharedRef<Bitmap>`。Expo 转换器检查实际 payload，PhotoTemp 再检查实际对象类。调试路径已构建，R8 规则保留两类名称，正式 minify 构建仍待验证。
- Picker 使用 AndroidX Activity 1.11.0 的 `PickVisualMedia` 和 `PickMultipleVisualMedia`，由 Expo Activity Results 注册。系统选择器支持的有序选择通过请求开启，文档选择器回退保留 provider 返回的顺序并截断至请求数量。原生支持 1–10 张，当前业务入口原本只消费一张，仍请求一张。
- Picker 在 Kotlin 中验证 `content://`、MIME、实际图像头与像素边界，单张最多 40 MiB，使用流式写入。批次导入失败时回收本批已导入的文件，单个删除失败会在下次选图重试，进程结束后由 stale session 扫描兜底。同一运行时中，Activity 重建回传可按请求 ID 唤醒等待者。进程终止且原 JS 路由已经丢失时，恢复回传无主，用户重新发起选图。
- 暂存使用 session 锁、UUID、`.part`、flush、fsync 和原子 rename。主图和缩略图先生成，再逐个原子移动至 `Document/photos`，两份发布后才开始餐食事务。任一发布失败时回收本次发布内容。文件发布成功、事务失败或进程提前退出时，由立即回收与启动孤儿扫描兜底。成功的 SQLite 事务只引用已发布文件。正式照片位于独立目录，临时文件释放和 session 恢复均只处理缓存目录。

## SQLite 与重拍恢复

- 追加 v9 的 `retake_operations`。重用新餐食唯一 client op ID 作为 operation ID，操作表没有级联外键。新餐食、照片、任务、适用的授权记录、沿用的餐次与重拍意图在同一事务提交。
- 恢复检查新餐食、对应照片与 AIJob、主图长度和 SHA-256、缩略图非空。验证后在同一个 SQLite 事务内重查旧餐食的删除资格、执行逻辑删除并标记 completed。旧餐食缺失或已软删时可幂等完成。SQLite 或文件读取异常保留 pending。新关联记录缺失时记录 failed，保留旧餐食。用户手动清除数据时，操作表也随之清除。
- 文件删除发生在旧餐食逻辑删除事务提交后，采用既有引用检查，失败由启动扫描重试。恢复在首屏后的启动维护中运行，遵循数据清除准入锁。终态保留 30 天，pending 保留以便重试。

## 验收证据

| 项目 | 结果 |
| --- | --- |
| TypeScript、ESLint、Node、Jest、密钥扫描、`npm run verify` | PASS。Node 517，Jest 284。ESLint 有一条既有未使用变量警告，零错误 |
| `git diff --check` | PASS，提交前检查 |
| ARM64 Android 构建 | PASS。隔离调试 APK 79,827,369 字节，Instrumentation APK 42,400,637 字节。两包均只含 arm64-v8a |
| Kotlin JVM | PASS，7 项 |
| Redmi K60 Android 15 / API 35 / arm64-v8a Instrumentation | PASS，21 项，含合约排序/限额/取消、真实 content URI 流、MIME/文件尺寸错误、JPEG 解码、释放与正式文件隔离。另分别运行 A/B/C，每次按预期杀死测试进程，重启后的三个恢复断言均通过 |
| 真实 UI，系统单选及 ImageManipulator | PASS，系统 Photo Picker 单张实际导入，原生事件显示 1440×1080 主图、320×240 缩略图、临时输入释放，隔离应用正式目录有两份输出 |
| 真实 UI，Camera 拍摄和 PictureRef 端到端保存 | UNVERIFIED。隔离包本轮没有观察到可确认的拍摄成功日志 |
| 真实 UI，多选、文档回退、Activity 重建及 EXIF 像素方向专项 | UNVERIFIED。合约顺序与限额已有 Instrumentation，业务入口仍是单选 |
| 重拍恢复与中断 | Node PASS。事务故障注入覆盖逻辑删除后写 completed 之前的回滚、旧记录已删、缺失缩略图、替代记录缺失和重复恢复。真实应用进程在重拍事务间终止的验收 UNVERIFIED |
| 数据库迁移 | Node SQLite PASS。使用实际 v8 schema 的文件库及合成餐食、照片、任务、未授权任务和既有授权，覆盖未提交迁移回滚、重复迁移及全新数据库。正式内测旧 APK 及其实际数据库的原位升级 UNVERIFIED |
| Picker 导入中断、批次部分失败、正式 minify 构建 | UNVERIFIED |
