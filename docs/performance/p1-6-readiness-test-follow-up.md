# P1-6 Readiness 并发测试稳定性

状态：待修复。生产代码和已归档的测量结果已随 P1-6 合入。

[test_two_failed_middle_rounds_keep_waiting_for_stale_refresh](../../backend/tests/test_readiness.py#L840) 在 `_join` 返回前记录探针数量，此时验证连接可能还在归还。测试随后等待固定的 200 ms，再断言池中只剩旧刷新的连接。复核时将验证连接退出延迟 350 ms，复现了连接归还断言的误报。

后续用连接归还事件确认每个等待者都已交还连接，再检查池占用和 SQL 顺序。用事件固定迟到探针进入等待的时序，保留失败探针返回 503、旧结果不写回和成功结果仅在连接正常退出后发布的断言。在真实 SQLite 和隔离 PostgreSQL 上复跑该回归，并覆盖延迟归还连接的场景。
