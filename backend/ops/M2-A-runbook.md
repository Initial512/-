# M2-A 测试与维护

代码目录：`/opt/qingshiji-m1-test/m2a-auth-release/backend`。仅授权测试，不是生产发布。

```sh
sudo env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple python3 -u ops/validate_auth_environment.py
```

每次新建随机项目、凭据和本机端口；先建0001旧表和旧任务，再升级head。认证测试各自创建独立PG schema，不清空共享数据库。测试结束停止自己的容器，保留卷与脱敏证据。

测试邮件仅在API容器私有目录`/tmp/qingshi-test-mail`；Token恢复状态仅在`/tmp/qingshi-auth-validation.json`，不复制进报告。不要公开完整docker inspect环境变量或这些私有文件。

管理员维护工具不在runtime镜像中，可明确复制到自己的API容器后执行：

```sh
sudo docker cp ops/auth_maintenance.py <API容器名>:/tmp/auth_maintenance.py
sudo docker exec -e PYTHONPATH=/app <API容器名> python /tmp/auth_maintenance.py purge
sudo docker exec -e PYTHONPATH=/app <API容器名> python /tmp/auth_maintenance.py disable --user-id <UUID>
sudo docker exec -e PYTHONPATH=/app <API容器名> python /tmp/auth_maintenance.py enable --user-id <UUID>
```

purge执行30天注销匿名化及90天审计保留策略；本阶段没有安装全局cron。恢复账号按email_verified_at决定active或pending，不能绕过邮箱验证。

从summary.json确认项目名后，仅恢复该项目db/api，先DB后API；审核结束再stop。可以按项目标签精确查找，但不要全局prune或删除卷。旧M1项目始终不动。

M2-B依赖客户端single-flight刷新、SecureStore存储、401后最多刷新一次、重放撤销后重新登录。还需先落实本地数据集隔离和显式历史归属；账号登录不等于健康数据同步。
