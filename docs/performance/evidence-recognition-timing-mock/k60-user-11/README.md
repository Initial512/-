# K60 用户 11 隔离 Mock 真机验收

2026 年 12 月 3 日在 K60（23013RK75C，Android 15）用户 11 上完成。基线为 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。共记录 8 次尝试，含 1 次系统返回试跑。拍照、相册、Android 系统返回、提交 429 和 Provider 超时均有真机记录。数据用于核对埋点和统计口径。

## 构建、安装与隔离

| 项目 | 核对结果 |
| --- | --- |
| 诊断 APK | `com.aihealth.mvp.framediag`，仅安装在用户 11。版本 `0.4.9 / 71`，ARM64 release，使用诊断签名 |
| APK SHA-256 | `57d1bdbacd2de0c197cb5758a22b87cae60981cf191ad731802d51445c31a3aa`，设备安装文件与构建产物一致 |
| 正式 APK | `com.aihealth.mvp`，前后均为 `0.4.9 / 71`，版本、安装路径、更新时间和文件摘要一致 |
| 正式 APK SHA-256 | `269749f9c8820c7974ec58d9019c144fa796c07037c2a2c7e07148a8e9d3b7e1` |

- 构建在临时副本中应用[已复核的工作树差异](reviewed-source.patch)和[诊断补丁](prepare-build.py)。[实际构建源码压缩包](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/actual-build-source.tar.gz)与[逐文件摘要](actual-source-sha256.txt)覆盖 1,137 个文件，包含生成的 Android 输入。基线加两个补丁可重建其中 1,047 个 Expo prebuild 之前的文件，逐文件匹配本次构建。[诊断 APK](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/qingshiji-k60-frame-acceptance.apk) · [构建日志](gradle-build.log) · [APK 验签](apk-signature.txt)
- 诊断识别 transport 只向 USB 回环 `http://127.0.0.1:39141` 发送识别 POST 和操作状态 GET。App 启动时确认外部地址会在 fetch 前被拒绝。编译后的 APK 配置只允许回环 IP 明文连接，默认没有 HTTPS 信任根。Mock 只监听主机回环，使用临时 SQLite、现有 API 和 Worker、FakeProvider。主机隔离配置拒绝出站连接，进程预检确认保留地址在连接前被拒绝。[APK 网络配置](apk-network-policy.txt) · [设备预检](device-preflight.txt) · [Mock 就绪状态](mock-readiness.json) · [服务端原始日志](mock-server.log)
- 验收沿用已复核的埋点、现有页面、队列和轮询。正式包只读取版本与 APK 指纹。验收结束后原盲审任务 `t1100119` 已热恢复，本轮的 USB 映射已移除，盲审的映射保留。[安装前](device-before.txt) · [验收后](device-after.txt) · [摘要核对](device-package-verification.json) · [任务恢复](device-restored.txt)

## 拍照与相册首帧

两条入口都提交[同一固定合成 JPEG](fixed-fixture.jpg)。拍照使用真实相机页和快门按钮，由诊断包把固定 JPEG 交给快门回调，因此本次覆盖拍照入口和提交链路，拍摄成像质量未验收。相册在 Android 系统照片选择器的「照片」页选取诊断包发布的本地 JPEG。两端在提交前核对原图 SHA-256，服务端收到的编码图摘要也逐尝试核对。相册录屏在选择后、诊断 App 恢复前台时开始。

录屏和页面节点确认「正在识别」在前、「识别结果」在后。两次埋点都取同一客户端 `performance.now()`，按 `attemptId` 配对。全部 7 条入队记录均按 `operation_id` 核对客户端与服务端的 `request_id`。录屏时间用于确认页面顺序，统计直接用埋点差值。[录屏页面顺序及截图位置](video-page-order.json) · [逐尝试配对](paired-attempts.json)

| 入口 | 配置 | 首帧到首帧 | 录屏 |
| --- | --- | ---: | --- |
| 拍照 | 快速成功 | 1,270.57 ms | [拍照快](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/camera-fast.mp4) |
| 相册 | 快速成功 | 1,292.35 ms | [相册快](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/album-fast.mp4) |
| 拍照 | 慢速成功 | 4,124.28 ms | [拍照慢](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/camera-slow.mp4) |
| 相册 | 慢速成功 | 4,133.09 ms | [相册慢](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/album-slow.mp4) |

## Android 系统返回

从「饮食」拍照。识别页首帧出现且原操作的首个 GET 在 Mock 挂起时，用 K60 真实输入事件 `adb shell input keyevent KEYCODE_BACK` 触发 Android 系统返回。一次返回退回「饮食」一层，埋点记录一条 `left_page`。随后放行同一个 GET，持久化完成。约 10 秒后从「饮食」点开同一餐，前台详情显示已保存的水饺和营养结果。

| 相对识别页首帧的设备单调时间 | 事件 |
| ---: | --- |
| 0 ms | 识别页前台首帧 |
| 625.84 ms | 原终态 GET 发起 |
| 855.21 ms | 系统返回，记一条 `left_page` |
| 1,424.63 ms | 原终态 GET 收到成功 |
| 1,435.91 ms | 原任务落库 |

原尝试 `mx74f9lp-djj24pa3j9t-2` 没有结果首帧或旧版双帧汇总，重开后仍归为主动离页。先行试跑也记录了一次主动离页，因 UI 查找超过 13 秒挂起上限，原 GET 超时，之后由后续轮询取得结果。试跑的原始事件保留，两个离页样本均不进入达标率或双帧分位数。[系统返回录屏](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/hardware-back-verified.mp4) · [放行前截图](hardware-back-verified-after-back-before-release.png) · [重开截图](hardware-back-verified-reopened.png) · [试跑录屏](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/hardware-back.mp4)

## 达标率与分段耗时

- **3 秒达标率为 2/6（33.3%）**。分母为 4 次有双帧的成功、1 次已显示识别页的 429、1 次已显示识别页的 Provider 超时。首帧差值恰好 3,000 ms 时计为达标。[本机统计](metrics.json) · [恰好 3,000 ms 的隔离主机回归](../p2-android-back/joined.json)
- **P50 为 1,292.35 ms，P95 为 4,133.09 ms**。分位数用最近秩法，两项均使用 4 次双帧成功。主动离页 2、主动取消 0、缺失帧 0，分别从两类指标中排除。
- 429 的识别页先出现，随后提交返回 `rate_limited`。服务端入队行数为 0，Worker 未领取，客户端未发起状态 GET，恰好计 1 次未达标。识别 `request_id`、排队、Provider、轮询、终态 GET RTT 留空，原因逐字段记录。HTTP 中间件为该 POST 生成的追踪 ID 单独保留。Provider 超时在 Mock 延迟后返回 `provider_timeout`，也恰好计 1 次未达标。[429 录屏](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/rate-limited.mp4) · [超时录屏](../../../../health-ai-app/artifacts/recognition-timing-k60-user11/recordings/provider-timeout.mp4)

排队取服务端入队提交完成到 Worker 领取。Provider 取 Worker 单调时钟的调用起止。轮询等待取服务端终态提交完成到首次 GET 读出终态。终态 GET RTT 取客户端单调时钟的发起到响应。排队与轮询原始时间点来自同一台 Mock 主机。轮询等待与 RTT 可因挂起 GET 重叠，各段单列。

| 样本 | 排队 ms | Provider ms | 轮询等待 ms | 终态 GET RTT ms |
| --- | ---: | ---: | ---: | ---: |
| 拍照快 | 90 | 673.07 | 282 | 19.14 |
| 相册快 | 87 | 673.53 | 284 | 14.83 |
| 拍照慢 | 89 | 3,725.13 | 58 | 24.79 |
| 相册慢 | 92 | 3,724.02 | 39 | 22.73 |
| 系统返回 | 90 | 184.90 | 1,025 | 798.80 |
| Provider 超时 | 90 | 1,253.25 | 470 | 17.31 |
| 提交限流 | | | | |

逐尝试归档保留试跑的 315,401 ms 轮询等待及原始时间点。该值包含试跑的多次挂起与后续恢复。[客户端原始 logcat](diagnostic-logcat.txt) · [客户端结构化事件](device-events.jsonl) · [设备操作日志](device-actions.jsonl) · [服务端日志](mock-server.log) · [逐尝试分段与缺失原因](paired-attempts.json)

## Mock 延迟配置

| 场景 | Worker 领取前延迟 | FakeProvider 调用延迟 | GET 控制 |
| --- | ---: | ---: | --- |
| 快速成功 | 80 ms | 670 ms | 按原策略轮询 |
| 慢速成功 | 80 ms | 3,720 ms | 按原策略轮询 |
| 系统返回 | 80 ms | 180 ms | 首个 GET 挂起，收到返回后放行，最长 13 秒 |
| 提交限流 | | | POST 等待 1 秒后由现有限流返回 429。前一分钟内需有成功入队的请求 |
| Provider 超时 | 80 ms | 1,250 ms | 按原策略轮询，FakeProvider 返回 `provider_timeout` |

## 复跑

以下命令从独立工作树根目录执行。使用 Android SDK、ADB、JDK 21、与工作树锁文件匹配的本地 Node 依赖和 Gradle 缓存，以及安装了后端测试依赖的 Python 3.12。复跑也可使用上面已验签的 APK。诊断包在用户 11 启动时将固定样图发布到系统照片选择器。验收结束保留了诊断样本，以便查看本轮结果。

```bash
repo="$PWD"
evidence="$repo/docs/performance/evidence-recognition-timing-mock/k60-user-11"
build_src="$(mktemp -d /tmp/k60-frame-source.XXXXXX)"
run_root="$(mktemp -d /tmp/k60-frame-run.XXXXXX)"
mock_python=python3.12
serial=9bf4704
diag=com.aihealth.mvp.framediag
base="$(cat "$evidence/baseline-sha.txt")"

git archive "$base" health-ai-app backend | tar -x -C "$build_src"
(cd "$build_src" && git apply "$evidence/reviewed-source.patch")
cp -a "$repo/health-ai-app/node_modules/." "$build_src/health-ai-app/node_modules"
"$mock_python" -B "$evidence/prepare-build.py" "$build_src/health-ai-app"
(
  cd "$build_src/health-ai-app"
  export EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 APP_VARIANT=preview EAS_BUILD_PROFILE=preview
  node_modules/.bin/expo prebuild --platform android --no-install
  "$mock_python" -B "$evidence/prepare-build.py" "$PWD" native
  cd android
  ./gradlew :app:assembleRelease --offline --no-daemon
)
apk="$build_src/health-ai-app/android/app/build/outputs/apk/release/app-release.apk"
shasum -a 256 "$apk"
apksigner verify --print-certs "$apk"
aapt2 dump badging "$apk" | head -n 1

bash "$evidence/device-state.sh" "$serial" > "$run_root/device-before.txt"
adb -s "$serial" install --user 11 -t "$apk"
bash "$evidence/device-state.sh" "$serial" > "$run_root/device-after-install.txt"
```

小米系统若提示确认安装，按设备提示确认诊断包，安装命令仍须限定 `--user 11`。本轮在操作者确认后安装成功。复跑需要一份空的诊断数据，已有验收结果需要保留时先归档，再清理该诊断包。

```bash
(
  cd "$build_src/backend"
  export PYTHONPATH="$PWD:$PWD/tests"
  exec sandbox-exec -p '(version 1) (allow default) (deny network-outbound)' \
    "$mock_python" -B "$evidence/mock-server.py" "$run_root/device-mock" "$PWD/tests/fixtures.json"
) > "$run_root/mock-server.log" 2>&1 &
mock_pid=$!
```

等待 Mock 日志出现 `ready`，核对返回值为 Mock、禁用真实 AI、SQLite、禁止出站。确认设备前台用户为 11，再启动诊断 APK。若设置了相机权限弹窗，只给诊断 APK 授权。相册在「照片」页选择最近的 `Qingshi-K60-Fixed-Frame.jpg`。入队前会核对样图摘要。

```bash
curl --noproxy '*' --fail http://127.0.0.1:39141/_diag/ready | tee "$run_root/mock-readiness.json"
adb -s "$serial" reverse --list > "$run_root/usb-reverse-before.txt"
adb -s "$serial" reverse --no-rebind tcp:39141 tcp:39141
test "$(adb -s "$serial" shell am get-current-user | tr -d '\r')" = 11
adb -s "$serial" shell pm clear --user 11 "$diag"
adb -s "$serial" shell pm grant --user 11 "$diag" android.permission.CAMERA
adb -s "$serial" shell am start -W --user 11 -n "$diag/.MainActivity"
```

诊断首页出现后，先归档启动预检。下面的驱动会提交样图、等待首帧、录屏并归档原始事件。限流紧接慢速拍照执行，复用一分钟内的已有入队记录。运行中发生断言失败时应保留该次日志。

```bash
diag_pid="$(adb -s "$serial" shell pidof "$diag" | tr -d '\r')"
adb -s "$serial" logcat -d --pid="$diag_pid" -v threadtime -s ReactNativeJS:I QingshiFrameDiag:I \
  | rg 'fixed-fixture-published|FRAME_DIAG_POLICY' > "$run_root/device-preflight.txt"
mkdir -p "$run_root/recordings"
swiftc "$evidence/screen-ocr.swift" -o "$run_root/screen-ocr"
swiftc "$evidence/video-check.swift" -o "$run_root/video-check"
for case in hardware-back-verified camera-fast album-fast album-slow provider-timeout camera-slow rate-limited; do
  "$mock_python" -B "$evidence/device-driver.py" "$serial" "$case" "$run_root" "$run_root/recordings" || break
done
"$run_root/video-check" "$run_root/recordings" > "$run_root/video-page-order.json"
"$mock_python" -B "$evidence/summarize-device.py" "$run_root"
bash "$evidence/device-state.sh" "$serial" > "$run_root/device-after.txt"
adb -s "$serial" shell am force-stop --user 11 "$diag"
adb -s "$serial" reverse --remove tcp:39141
adb -s "$serial" reverse --list > "$run_root/usb-reverse-after.txt"
cmp "$run_root/usb-reverse-before.txt" "$run_root/usb-reverse-after.txt"
kill -TERM "$mock_pid"
```

核对正式包前后的版本与摘要，恢复记录在 `device-before.txt` 的盲审任务。复核本次已归档数据可直接运行 `python3.12 summarize-device.py .`。从本目录运行 `shasum -a 256 -c SHA256SUMS` 校验归档文件。
