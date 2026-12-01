# P2-8 食谱推荐限并发与请求体后鉴权验收

## 合入范围

- 集成基线 `df5badb864b6eb3ed881702c3be6f82fc7ed800c`。
- 限并发提交 `6a525d074dee2bc355683ff84c764545a915f5b3`。
- 请求体后鉴权修复提交 `615d153a0cd79ffb1180dafdc0c6eae870738a93`。
- 本地 `master` 合并提交 `b2449a5c39623977ef555093f2e266a460efb1a1`，两项原始提交均可从该版本检出。发布和验收使用同时包含两个提交的版本。

生产变更集中在 [API 入口](../../../backend/app/main.py)。托管食谱请求在读取请求体前，按后端验证的账号 ID 获取每进程每账号一个槽位。同账号并发返回 `429 rate_limited` 和 `Retry-After: 5`，同出口的其他账号在共享入口限制内可提交。正常结束、异常及客户端断开均释放槽位。读取请求体后再次校验会话。

[专项测试](../../../backend/tests/test_recipe_admission.py) 用 ASGI 请求体屏障分别验证登出与令牌过期。两个用例都断言 `401 auth`、任务/预留/账务计数无增量、预算账户的已预留及已支出金额不变。新会话携带同一 `Idempotency-Key` 可提交，后续重放复用原任务且仅保留一份预留。定向测试覆盖 `legacy_mock`、识别与照片限额。

## 合入前后 SQLite 回归

合入前使用独立候选提交 `b2449a5c39623977ef555093f2e266a460efb1a1`。合入后从本地 `master` 的实际合并提交 `b2449a5c39623977ef555093f2e266a460efb1a1` 重新建立干净检出，两次运行相同的三组命令。环境为 macOS arm64、Python 3.12.14、SQLite 3.53.1、pytest 8.3.5。清除 `QINGSHI_AUTH_TEST_DATABASE` 后，每个用例使用隔离 SQLite 文件。

| 范围 | 合入前通过 / 跳过 | 合入后通过 / 跳过 |
| --- | ---: | ---: |
| P2-8 专项 | 5 / 0 | 5 / 0 |
| 后端定向 | 136 / 9 | 136 / 9 |
| 后端 SQLite 全量 | 489 / 33 | 489 / 33 |

定向跳过项涉及 PostgreSQL 行锁、注册并发和照片事务锁。全量跳过项还包含 PostgreSQL 身份与会计锁等检查。实际命令、源码 SHA 和逐项跳过原因在 [SQLite 实跑记录](sqlite-test-results.txt)。基线到候选和基线到合入版本的 `git diff --check` 均通过。

## 复现

从仓库根目录执行。首次检出可按 [后端开发说明](../../../backend/README.md) 在 `backend/` 运行 `uv sync --frozen` 安装 Python 3.12 测试依赖。默认使用该仓库的 `backend/.venv/bin/python`，可以通过 `PYTHON` 指向已安装项目测试依赖的 Python。脚本使用独立临时目录与 SQLite，从固定的鉴权修复提交取同一份测试，在四个独立源码版本上运行 `-k rechecks_session_after_body`，并校验两条参数化用例的结果。

```bash
bash docs/performance/evidence-p2-8-recipe-admission/verify-session-recheck.sh
```

可传入完整 SHA 固定最后一组。前三组用于历史对照，最后一组默认使用当前干净检出的 HEAD。脚本会打印临时日志目录。

| 源码版本 | 登出与过期两项结果 |
| --- | --- |
| `df5badb` | 2 通过 |
| `6a525d0` | 2 项预期失败。两项均返回 `202`，各新增 1 个任务、1 份预留、2 条账务记录 |
| `615d153` | 2 通过 |
| 合并提交 `b2449a5` | 2 通过 |

[三版本与合并提交对照结果](session-recheck-results.txt)

PostgreSQL 联合回归留待第二批合入后，以最终 API 和队列复测鉴权顺序、槽位释放与幂等账务。真机验收后置。
