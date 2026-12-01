# P2-5 批量取消的账务一致性与 SQL 测量

## 固定版本

| 角色 | 完整 SHA |
| --- | --- |
| 批量取消前的测量基线 | `6dc806c6c590b93448c7a9d8016e59592a2d9228` |
| 批量化 | `9d9a7d54225980687a2d071feb736af1599b5cf5` |
| 缺价优先级和窗口回放修复 | `823c91b7cfb07be459cef2ef998a597988e0f15e` |
| 集成前的本地 `master` | `fa8bee0048dcdf7631292388c599d730853a70bc` |
| 合并提交 | `9f72dcede7f62034e3a939826a1af0f363741c7d` |

合并提交保留两个原始提交。生产差异仅在 `backend/app/queue.py`。前后两轮验收均在合并提交的干净检出运行。合并后验收时，本地 `master` 已指向该 SHA。本归档随后以纯文档和证据提交进入 `master`。

来源工作树开工时干净。主工作树的暂存区和已跟踪文件干净。首次状态读取列出 7 个未跟踪文件，记录保留快照前其中 1 项已消失。其余 6 项与合入路径无重叠，推进前后两次 SHA-256 校验一致。

## 实跑环境与回归

macOS 27.2.1 arm64、Python 3.12.14、pytest 8.3.5、SQLite 3.53.1、PostgreSQL 17.4、SQLAlchemy 2.0.40、psycopg 3.2.6、FastAPI 0.115.12。SQLite 使用测试夹具的本地数据库。PostgreSQL 使用独立临时集群，仅监听权限为 0700 的 Unix 套接字。测试使用合成账号、合成预算和假 provider。真实价格路径使用测试价格行。

| 阶段 | 数据库 | 批量取消通过 / 失败 / 跳过 | 后端全量通过 / 失败 / 跳过 |
| --- | --- | --- | --- |
| 推进前候选 | SQLite | 16 / 0 / 10 | 536 / 0 / 46 |
| 推进前候选 | PostgreSQL | 26 / 0 / 0 | 582 / 0 / 0 |
| 推进后合并提交 | SQLite | 16 / 0 / 10 | 536 / 0 / 46 |
| 推进后合并提交 | PostgreSQL | 26 / 0 / 0 | 582 / 0 / 0 |

批量取消统计取同一次后端全量运行中的 `test_batch_cancel.py`。SQLite 的专项跳过项为 9 个 PostgreSQL SQL 测量用例和 1 个 PostgreSQL 并发锁回归。全量跳过原因保留在原始日志和 JUnit XML。

已跑 `missing-first`、`missing-last`、滑动窗口内曾达到和从未达到阈值、退款与预算预留、重复取消，以及处理中途和最终删除处注入失败后的事务回滚。PostgreSQL 还验证了批量删除与完成、入队、认领争用时的锁顺序及账务结果。

## 测量口径与三版对照

驱动调用数来自 SQLAlchemy 的 `before_cursor_execute`，每个游标执行事件记一次。语句数以每组参数计数，`executemany` 按参数组数累加。这两个口径均来自应用连接上的计数器。删除只统计 `delete_user_content` 内部，原始 JSON 另含 HTTP 请求的全程计数。恢复隔离统计 `quarantine_restored` 整体。滚动窗口读数是账务预留表关联查询的游标调用次数。

| 路径 | 任务数 | `6dc806c` 调用 / 语句 | `9d9a7d5` 调用 / 语句 | `823c91b` 调用 / 语句 |
| --- | ---: | ---: | ---: | ---: |
| 用户删除 | 1 | 9 / 9 | 9 / 9 | 9 / 9 |
| 用户删除 | 10 | 126 / 126 | 17 / 50 | 16 / 50 |
| 用户删除 | 50 | 646 / 646 | 17 / 210 | 17 / 210 |
| 用户删除 | 200 | 2596 / 2596 | 17 / 810 | 17 / 810 |
| 恢复隔离 | 4 | 37 / 41 | 15 / 29 | 15 / 29 |
| 恢复隔离 | 12 | 93 / 105 | 21 / 61 | 19 / 61 |
| 恢复隔离 | 52 | 373 / 425 | 21 / 221 | 21 / 221 |
| 恢复隔离 | 200 | 1409 / 1609 | 21 / 813 | 21 / 813 |
| 真实价格滚动窗口 | 200 | 1808 / 2008 | 23 / 815 | 23 / 815 |

真实价格滚动窗口读取次数为 **200 → 1 → 1**。合入前后独立运行均确认三组 200 条任务分别为 **17、21、23 次驱动调用**，对应 **810、813、815 条语句**。滚动窗口均只读一次。低样本组的驱动调用会随 SQLAlchemy 的批次分组变化，原始结果保留各次实际值。

八组归一化账务快照按请求创建顺序编号，保留请求、预留、账务分录、尝试、预算、载荷与结果。三个固定提交和两次集成运行的八组快照相等。归一化快照可见 [normalized-accounting.jsonl](normalized-accounting.jsonl)。

## 原始证据

- [基线 JSONL](original/6dc806c.jsonl)、[批量化 JSONL](original/9d9a7d5.jsonl)、[修复后 JSONL](original/823c91b.jsonl) 和 [真实价格窗口 JSONL](original/real-price-ticking.jsonl) 是原始测量输出。窗口文件的三行按上表的三个版本排列。原测量的队列源码副本经 Git blob 哈希核对，与各固定提交一致。
- [中间版故障复现](original/9d9a7d5-fault-reproduction.log) 保留两种缺价顺序与曾达到阈值用例在两种数据库上的预期失败。修复分支原始全量日志见 [SQLite](original/823c91b-sqlite-full.log) 和 [PostgreSQL](original/823c91b-postgresql-full.log)。
- [集成日志、JUnit XML 和测量 JSONL](integration/) 分别以 `candidate-` 和 `master-` 开头。文件内容的校验值见 [SHA256SUMS](SHA256SUMS)。

## 从干净检出复跑

从包含固定提交和本归档的仓库运行。提前安装后端依赖，`PGBIN` 指向含 `initdb`、`pg_ctl` 和 `postgres` 的目录。命令写入新目录，原始证据保留在归档中。

```bash
REPO="$(git rev-parse --show-toplevel)"
EVIDENCE="$REPO/docs/performance/evidence-p2-5-batch-cancel"
WORK="$(mktemp -d)"
export PYTHON="$REPO/backend/.venv/bin/python"
export PGBIN=/absolute/path/to/postgresql/bin
REV="$(git -C "$REPO" rev-parse master)"

git -C "$REPO" worktree add --detach "$WORK/checkout" "$REV"
(
  cd "$WORK/checkout/backend"
  git diff --check fa8bee0048dcdf7631292388c599d730853a70bc HEAD
  bash "$EVIDENCE/run.sh" sqlite "$WORK/sqlite" tests
  bash "$EVIDENCE/run.sh" postgresql "$WORK/postgresql" tests
)
"$PYTHON" "$EVIDENCE/verify-evidence.py" "$WORK/postgresql/measurements.jsonl"
```

专项单跑可将 `tests` 改为 `tests/test_batch_cancel.py`，并为每次运行指定新的输出目录。若要复跑合并提交，将 `REV` 固定为 `9f72dcede7f62034e3a939826a1af0f363741c7d`。

历史对照使用相同探针。将上方 `REPO`、`EVIDENCE`、`PYTHON`、`PGBIN` 保持在同一 shell 内，从固定历史版本导出 `backend/`，将后续测试文件放在独立目录后运行。

```bash
HISTORY="$(mktemp -d)"
git -C "$REPO" show 823c91b7cfb07be459cef2ef998a597988e0f15e:backend/tests/test_batch_cancel.py \
  > "$HISTORY/test_batch_cancel.py"

for SHA in 6dc806c6c590b93448c7a9d8016e59592a2d9228 \
           9d9a7d54225980687a2d071feb736af1599b5cf5 \
           823c91b7cfb07be459cef2ef998a597988e0f15e; do
  mkdir "$HISTORY/$SHA"
  git -C "$REPO" archive "$SHA" backend | tar -xf - -C "$HISTORY/$SHA"
  (
    cd "$HISTORY/$SHA/backend"
    export PYTHONPATH="$PWD:$PWD/tests"
    status=0
    bash "$EVIDENCE/run.sh" postgresql "$HISTORY/run-$SHA" \
      "$HISTORY/test_batch_cancel.py" -k pg_measure || status=$?
    if [[ "$SHA" == 6dc806c* ]]; then
      test "$status" = 1
    else
      test "$status" = 0
    fi
  ) || exit
done
```

基线的驱动调用超过批量化用例的 25 次门限，历史回放时相关用例预期失败，测量值在断言前已写入。比较 `measurements.jsonl` 时耗时和执行计划分组可随运行变化。

## 单独跟踪

恢复隔离缺价路径缺少账务异常日志。后续单独补齐日志及回归，本次集成限于已复审的批量取消修复和验收归档。
