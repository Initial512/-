# 识图耗时埋点复核

首帧计时和照片计数对照固定使用 `a8392382b16f6b9e343c5dd2234f36c44a698d72` 的源码、测试和脚本。在该提交的独立检出中执行本页的离线复跑命令。

开工基线为 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。实现与证据均位于独立工作树，基线取自原工作树已提交的 HEAD。相机和相册流程、模型参数、Worker 队列和客户端轮询策略按基线运行。

## 计时与关联

- 客户端在 React 提交后，使用路由仍在栈顶且 AppState 为 `active` 时的下一个 `requestAnimationFrame` 回调标记「正在识别」和结果。两次取样均调用 `performance.now()`。这是 React Native 的前台帧标记，本轮用 JS 测试环境验证，实际设备屏幕呈现时刻未实测。
- 本地用 `jobId + attemptId` 关联两帧。前台切换和重渲染保留最早的起点。同一任务的手动重试生成新 `attemptId`，可以沿用已提交的 `operation_id` 和 `request_id`。客户端响应中的 `request_id` 经 `operation_id` 与服务端入队记录核对。
- 排队从入队事务提交返回计至领取事务提交返回。Provider 使用 Worker 的单调时钟包住实际 Provider 方法调用，保留纳秒起止值。轮询等待从终态事务提交返回计至服务端首次读出该终态。重复终态查询保留原事件，按服务端时间点取首次。事务提交前后的观测时间也保留。
- 排队和轮询等待使用服务端 Unix 毫秒。API 和 Worker 分属多台主机时，精度依赖服务端主机时钟同步。若读取碰上提交返回的观测间隙，或时钟偏移导致负差，归档计算保留原值，将该段标为缺失。
- 终态查询 RTT 使用客户端单调时钟，从该次 HTTP 请求进入 fetch 到收到成功响应头，单独记录。服务端首次读出与客户端收到终态响应各有原始事件。取消或异常没有执行到某个端点时，该段用 `null` 和原因表示。
- `recognition.timing` 延续原确认时刻起算的汇总字段。3 秒口径只使用识别页与结果页的帧标记。

## 隔离 Mock 结果

FastAPI TestClient、独立 SQLite 和 FakeProvider 生成服务端原始事件和响应。UI 回归使用真实页面、Runner、SQLite 和 HTTP 适配器，fetch 替身重放该次服务端 Mock 响应。测试对客户端帧、服务端各阶段和客户端 RTT 分别控制时钟。两套时钟各自计算耗时。

| 用例 | 排队 ms | Provider ms | 轮询等待 ms |
| --- | ---: | ---: | ---: |
| 对照 | 100 | 200 | 300 |
| Worker 延后领取 500 ms | 600 | 200 | 300 |
| Provider 延后返回 500 ms | 100 | 700 | 300 |
| 下一次轮询延后发现 500 ms | 100 | 200 | 800 |

三项独立延迟各自只增加对应段 500 ms。每个请求另做一次晚 200 ms 的终态查询来核对首次读取。排队、Provider、轮询等待分别有 9/9、8/9、9/9 个服务端请求可计算。主动取消在 Provider 调用前发生。客户端终态查询 RTT 有 10/10 次可计算，每次为设定的 17 ms。

| 指标 | 结果 | 样本与分母 |
| --- | ---: | --- |
| 3 秒达标率 | 37.5% | 3/8。3,000 ms 计为达标，3,001 ms 和 3,200 ms 未达标。分母含 5 次有双帧的成功、2 次已进入识别页的失败、1 次已进入识别页的超时 |
| P50 | 3,000 ms | 5 次有双帧的成功，最近秩 |
| P95 | 3,200 ms | 同一组 5 次成功，最近秩 |
| 主动取消 | 1 | 10 次客户端尝试中单列 |
| 缺失帧标记 | 1 | 10 次客户端尝试中单列。识别页处于后台，后来在前台显示结果 |

9 个服务端请求对应 10 次客户端尝试。其中一次服务端成功后客户端保存失败，手动重试只查询原操作，第二次尝试有自己的起点和结果帧。另有一次连续拍照和相册识别，验证两个任务的帧标记互相独立。客户端轮询截止测试单独验证 `poll_deadline` 和晚到响应。

## 原始事件与复跑

- [客户端逐尝试原始事件](client.jsonl)
- [服务端逐请求原始事件](server.jsonl)
- [服务端 Mock 响应](mock-responses.json)
- [两端 ID 对照、分段耗时及缺失原因](joined.json)
- [统计结果](metrics.json)
- [基线 SHA](baseline-sha.txt)

从独立工作树根目录执行。使用已安装项目依赖的 Python 环境和 Node 24。通过 `TIMING_PYTHON` 指定已有后端虚拟环境时，将路径指向其 Python 可执行文件。

```bash
TIMING_PYTHON=python3 bash docs/performance/evidence-recognition-timing-mock/run-mock.sh /tmp/recognition-timing-review
```

脚本运行隔离后端测试和对应 UI 回归，校验 ID 与统计结果。通过后将原始事件、对照和统计复制到指定目录。

## 客户端等待优化前后对照

结果详情原来在同一串行 SQLite 连接上读取照片数量和照片列表，两条语句使用相同的餐食、删除状态及正式照片筛选。结果页等待两条读取完成。优化后直接从同一份列表取得数量。列表读取失败时仍查数量，两个读取都失败时回退为 1，并沿用详情读失败提示。

对照复用一份服务端事件和响应，客户端用相同场景和时钟。对照测试将真实独立计数读取的第一个调用赋予 25 ms 虚拟成本，端点对齐测试仍可单独复跑。优化前，5 次有双帧的成功尝试都在结果落库后、结果帧前执行了这次额外读取。优化后，正常详情读取跳过该查询。双帧成功样本在进度首帧到终态响应、进度首帧到本地落库两段上前后相等。各请求的服务端分段耗时和各次尝试的终态查询 RTT 也分别相等。

| 指标 | 优化前 | 优化后 | 分母 |
| --- | ---: | ---: | --- |
| 3 秒达标率 | 37.5% | 50.0% | 各 8 次计入达标率的尝试，分别达标 3 次、4 次 |
| P50 | 3,000 ms | 2,975 ms | 各 5 次有双帧的成功 |
| P95 | 3,200 ms | 3,175 ms | 各 5 次有双帧的成功 |
| 结果落库至结果帧的虚拟等待 | 25 ms | 0 ms | 按同一请求配对的 5 次双帧成功 |
| 主动取消、缺失帧 | 各 1 | 各 1 | 各 10 次客户端尝试 |

边界样本从 3,001 ms 降到 2,976 ms。25 ms 是在 Mock 中设置的单次本地查询成本。真机查询耗时和屏幕呈现时刻待实测。

- [前后指标与五组逐请求配对](comparison/comparison.json)
- [对照共用的服务端原始事件](comparison/server.jsonl)
- [优化前客户端原始事件](comparison/before/client.jsonl)及[两端 ID 对照](comparison/before/joined.json)
- [优化后客户端原始事件](comparison/after/client.jsonl)及[两端 ID 对照](comparison/after/joined.json)

```bash
TIMING_PYTHON=python3 bash docs/performance/evidence-recognition-timing-mock/run-comparison.sh /tmp/recognition-timing-ab-review
```

对照脚本在临时副本中逆向应用本次唯一的优化补丁来获得优化前的客户端。优化前后均使用同一套埋点、测试和服务端响应。

## P2 复核

工作树基于 `e77e0d7a5a4e8a38f5ecc5ab2ba00521b18b42a1`。上节保留首轮归档，本轮输出在 `p2/`。

- **主动离页**同时覆盖「返回上一页」和「返回首页」。客户端时钟在进度首帧后第 150 ms 点击离页，每个按钮连点两次。每次尝试只有一条 `left_page`，之后仍记录原请求的终态查询及第 600 ms 的本地落库。再过 10,000 ms 打开同一餐可以查看已保存结果，原尝试没有结果帧或旧版耗时汇总。重渲染和 App 前后台切换的回归继续核对原起点。
- **提交 429**在进度首帧后第 583 ms 完成。后端测试触发真实限流分支，在独立 SQLite 中核验该 `operation_id` 的队列行数为零，Worker 无领取，FakeProvider 无调用。客户端只发送一次 POST，从服务端 Mock 重放 `429 rate_limited` 后写入一条失败。HTTP 审计追踪 ID 保留在原始事件中。识图请求 ID 为空。
- **逐项缺失**可在逐请求对照中查看。429 请求 ID 原因为 `submit_rejected_before_enqueue`，排队为 `request_not_enqueued`，Provider 为 `worker_not_claimed`，轮询为 `terminal_not_created`，终态查询 RTT 为 `terminal_get_not_sent`。已有入队记录沿用 `operation_id → request_id` 严格核对。

| 指标 | 隔离 Mock | 照片计数优化前 → 后 |
| --- | ---: | ---: |
| 3 秒达标率 | 3/9（33.3%） | 3/9（33.3%） → 4/9（44.4%） |
| P50 | 3,000 ms | 3,000 → 2,975 ms |
| P95 | 3,200 ms | 3,200 → 3,175 ms |

分母为 5 次有双帧的成功、3 次已进入识别页的失败（含 1 次 429）、1 次超时。P50/P95 只使用前述 5 次双帧成功。13 次尝试中另有 2 次主动离页、1 次主动取消、1 次缺失帧。11 条入队记录的 ID 均匹配。

- [客户端原始事件](p2/client.jsonl)
- [服务端原始事件与 429 核验](p2/server.jsonl)
- [逐请求 ID、分段和缺失原因](p2/joined.json)
- [分母与统计](p2/metrics.json)
- [照片计数优化前后对照](p2/comparison/comparison.json)

在独立工作树根目录运行。若默认 Python 未安装后端测试依赖，将 `TIMING_PYTHON` 指到项目的后端虚拟环境。

```bash
TIMING_PYTHON=python3 bash docs/performance/evidence-recognition-timing-mock/run-mock.sh /tmp/recognition-timing-p2
TIMING_PYTHON=python3 bash docs/performance/evidence-recognition-timing-mock/run-comparison.sh /tmp/recognition-timing-p2-comparison
(cd health-ai-app && npm run test:ui -- --runTestsByPath __tests__/meal-detail-reader.test.tsx)
```

## Android 系统返回 P2 复核

沿用 App 的单一 `hardwareBackPress` 监听。账号和页面拦截器按原顺序处理，确认可以退栈后，识别页复用「返回上一页」的离页动作。运行环境为隔离 Mock，客户端延时均使用虚拟时钟。

| 相对识别页首帧 | 客户端事件 |
| ---: | --- |
| 0 ms | 从「饮食」拍照进入「正在识别」，记录首帧 |
| 150 ms | 第一次 GET 已发出，响应仍被 Mock 暂停。调用 App 注册的系统返回回调，退一层回到「饮食」，写入一条 `left_page` |
| 600 ms | 原 GET 返回成功，原任务正常落库 |
| 10,600 ms | 从「饮食」重开同一餐，可见已保存的水饺识别结果。原尝试保留一条 `left_page`，结果首帧和旧版耗时汇总均为空 |

本轮共 14 次客户端尝试，12 条入队记录的请求 ID 均核对一致。3 秒达标率为 **3/9（33.3%）**，分母包含 5 次有双帧的成功、3 次失败和 1 次超时。3 次主动离页（页面按钮两种、系统返回一种）、1 次主动取消、1 次缺失帧单列。P50/P95 均以 5 次双帧成功计算，分别为 **3,000 ms / 3,200 ms**。照片计数虚拟成本对照组为 **4/9（44.4%）**、**2,975 ms / 3,175 ms**。

429 再次核验为未入队、未领取、无终态 GET，且恰好计 1 次未达标。照片详情回归核验列表读取成功时跳过独立计数，列表读取失败时使用计数查询回退。

- [客户端原始事件](p2-android-back/client.jsonl)
- [服务端原始事件及 429 核验](p2-android-back/server.jsonl)
- [逐尝试分类、请求 ID 和缺失原因](p2-android-back/joined.json)
- [统计分母及 P50/P95](p2-android-back/metrics.json)
- [照片计数优化前后对照](p2-android-back/comparison/comparison.json)

从独立工作树根目录运行。后端测试依赖安装在虚拟环境时，使用 `TIMING_PYTHON` 指定该环境的 Python。

```bash
TIMING_PYTHON=python3 bash docs/performance/evidence-recognition-timing-mock/run-mock.sh /tmp/recognition-timing-android-back
TIMING_PYTHON=python3 bash docs/performance/evidence-recognition-timing-mock/run-comparison.sh /tmp/recognition-timing-android-back-comparison
(cd health-ai-app && npm run test:ui -- --runTestsByPath __tests__/router-dispatch.test.tsx __tests__/meal-detail-reader.test.tsx __tests__/ui/recognition-ui-to-queue.test.tsx)
```

## K60 用户 11 真机验收

独立诊断 APK 完成隔离 Mock 真机验收。3 秒达标率为 2/6（33.3%），4 个双帧成功样本的 P50/P95 为 1,292.35 / 4,133.09 ms。Android 系统返回后原查询落库，同一餐重开可见结果。构建来源、原始事件、逐尝试关联、录屏和复跑命令见 [K60 用户 11 真机归档](k60-user-11/README.md)。

## 本地候选复核

- [识别页前台长轮询的时序、SQLite 和客户端复跑](foreground-long-poll.md)
- [Worker 入队唤醒的 PostgreSQL 时序、故障验证和复跑](worker-wake.md)
- [通知与长 GET 的复核修复、修前后时序和复跑](review-notify-and-wait.md)
- [长 GET 数据库取消与后台通知发送复核](review-db-cancel-notifications.md)
- [长 GET 存活探测、首次建连和重连取消复核](review-checkout-cancel.md)
- [长 GET 冷启动首次方言初始化取消复核](review-cold-dialect-init.md)
