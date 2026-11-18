# M2-B.1 只读预检

日期：2026-11-17。阶段一在修改实现和启动测试前完成。后续状态见 M2-B1-validation-report.md。标签：PASS 已实测；FAIL 实测不满足；BLOCKED 缺少外部前提；UNVERIFIED 未实测。

## 工作区与基线

- PASS：HEAD `a8794cea6c2dff1a411e77c111db788de0b392a2`；App package.json=0.3.28/vc44。不是干净工作区，M0–M2-B成果主要尚未提交；见 [git-before.txt](evidence/M2-B1/git-before.txt)。不重置、不回退已有改动，不推送Git。
- PASS：已读 M1.1、M2-A、M2-B报告；本轮只补充验收，不重建账号业务。

## ECS 实际现场

2026-11-17 14:28 UTC，通过密钥 `ssh -o BatchMode=yes -o PasswordAuthentication=no qingshiji-ecs` 只读检查。

- PASS：Ubuntu内核5.15.0-198-generic，Docker29.1.3 / Compose2.40.3；根分区40GB，33GB可用。
- PASS：存在 `/opt/qingshiji-m1-test/m2a-auth-release/backend/{compose.yaml,openapi.json}` 和 M2-A两个保留Compose项目。最终项目 `qingshi-m2a-8c15660e53` 的API/PG均Exited(0)，不是运行中的服务。
- PASS：该API保留绑定127.0.0.1:36347→8000；PG无宿主映射，命名卷 `qingshi-m2a-8c15660e53_pgdata` 保留。M1.1等其他卷也保留。本轮未启动、迁移、清空或覆盖这些卷。
- BLOCKED：`ss -lntp`无80/443业务监听；未发现 `/etc/letsencrypt/live`、nginx/caddy配置目录或测试目录代理配置。没有获知有效受信HTTPS域名/API地址。不能声称系统其他位置绝无证书，但现有证据不足以验证HTTPS。
- 按用户要求停止真实公网联调；不新建自签证书、不关闭TLS校验、不改安全组、不开放注册或数据库。仅SSH可达不等于HTTPS可用。也不因缺HTTPS而无目的重启旧M2-A容器。

## APK / 签名 / 设备

- PASS：artifacts实际有 `health-ai-app/artifacts/轻食记-0.3.28-vc44-release-arm64.apk`，aapt确认包名com.aihealth.mvp、versionName0.3.28、versionCode44、targetSdk36。用户本轮明确确认分发基线为0.3.28/vc44。
- PASS：apksigner验证签名成功；证书SHA256 `f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e`，见certificate/sha256证据。
- BLOCKED：仓库内未找到原发行keystore/credentials文件；证书指纹不等于具备签名私钥。不得构建/发布正式APK；只有同签名的隔离升级候选具备时才能覆盖测试安装。
- PASS：USB设备型号23013RK75C，Android15/API35；包含独立accounttest2与正式com.aihealth.mvp。只读dumpsys显示手机正式包为0.3.22/vc38；不会覆盖、卸载或读取其私有健康数据。
- BLOCKED（优先环境）：没有已安装的Android16/API36模拟器system image或AVD；现有设备API35可用于独立回归，不能冒称API36结果。
- UNVERIFIED：正式APK内部数据库schema/照片目录的动态证据，需在隔离设备安装确认为实际分发的旧包，再创建合成数据后提取；不能从包版本或源代码推断运行库状态。

## 开发模式与可执行范围

- PASS：`src/config/accountFlags.ts` 要求__DEV__且EXPO_PUBLIC_ACCOUNT_DEV=true；默认关闭。ACCOUNT_API_URL空则本机合成auth，非空必须HTTPS。Access/Refresh不透明。
- PASS：`scripts/accounts/stage-device-test.sh`生成独立com.aihealth.mvp.accounttest2，Metro诊断还要求ACCOUNT_DIAGNOSTICS=true及development；正式包替换诊断模块。账号开发AI为离线transport，不接真实Key。
- 可以执行：源码只读审计；合成SQLite/照片及受控存储配额故障测试；必要的备份哈希/容量/恢复修复及回归；独立包真机UI/任务生命周期回归。允许构建隔离debug APK，不修改正式版本号。
- 暂不能执行：受信HTTPS的真实ECS客户端联调；同签名0.3.28正式包覆盖升级；API36真机/模拟器结论。上述阻断不阻止独立的数据安全检查。

## 只读命令摘要

`git rev-parse HEAD`、`git status --short`、报告读取；SSH `docker version/compose version/ps -a/volume ls/inspect`（只导出image/project/port/mount，无环境密钥）、`ss -lntp`、限定目录find、`df -h`；本地aapt、apksigner、APK SHA256；`adb devices/getprop/dumpsys package/pm path`。找不到证书目录、system-images和AVD的命令返回非零，作为缺少材料证据，不算测试通过。
