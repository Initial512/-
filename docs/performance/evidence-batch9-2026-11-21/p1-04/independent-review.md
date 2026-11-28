# P1-04 独立复验交接

工作区 `/Users/initial512/Desktop/AI健康APP`，分支 `master`，HEAD `f31e459a73723b912c53fef50d26d34e6f4f661f`。开发整改已完成，等待发现 P1-04 的原审查者确认。

1. 从原审查报告 P1-04 出发，核对本轮增量和实际源码中的尺寸行、数据分隔符、零块行以及 Trailer 空行。确认只在完成定界检查后才交付正文和允许 HTTP 200 回池。 [P1-04 审查原文](../../../reports/ENGINEERING_REVIEW_HISTORY.md#report-第九批-最终人工代码审核报告-本轮) · [本轮补丁](p1-04.patch)
2. 检查失败时响应和连接关闭、槽位释放、POST 只发送一次，以及下一独立请求可以新建连接。核对合法扩展、Trailer 和 Keep-Alive。 [红灯](red.log) · [绿灯](green.log) · [本机性能](perf-after.log)
3. 检查原有改动和 stash 保留情况。P2-01、P2-02 不在本轮范围。 [保留核对](preservation.log) · [前三项 P1 回归](prior-p1-recheck.log) · [开发报告](../../../reports/ENGINEERING_REVIEW_HISTORY.md#report-第九批-s12-s13-p1整改执行报告)

在仓库根目录可执行下列命令。测试使用本机 socketpair、Mock 和 Fixture。

```bash
(cd backend && env -u QINGSHI_AUTH_TEST_DATABASE PYTHONDONTWRITEBYTECODE=1 /private/tmp/qingshi-b8-python/bin/python -m pytest -p no:cacheprovider -q tests/test_deepseek_pool.py)
P1_PYTHON=/private/tmp/qingshi-b8-python/bin/python bash docs/performance/evidence-batch9-2026-11-21/p1-remediation/reproduce.sh all
git diff --check
git apply --reverse --check docs/performance/evidence-batch9-2026-11-21/p1-04/p1-04.patch
```

红灯证据来自生产源码修改前的测试执行。若需独立重跑红灯，可在隔离副本仅反向应用补丁的 `backend/app/deepseek_transport.py` 部分，然后保留当前测试重跑。原工作区及三个 stash 保持现状。复验继续使用本机数据，不访问生产或真实 DeepSeek，不进行 Git 写入或部署。
