# M1.1 隔离环境验收

只能在已授权的Docker主机、独立代码目录执行。需要Python3（标准库）、Docker Engine及Compose；镜像构建需要访问镜像仓库与Python包源。无DeepSeek连接或费用。

先只读检查（不自动安装Docker、不修改防火墙）：

```sh
bash backend/ops/server-checks.sh
```

在阿里云控制台人工核对该ECS实例关联的全部安全组，记录入站/出站规则和来源范围。禁止新增公网8000/5432。主机防火墙输出不能替代云安全组证据。检查80/443/8000/5432现有用途，不能停止占用服务。只读检查可能因无sudo权限而中断，保留已输出部分并请管理员读取其余规则。

执行隔离验收：

```sh
python3 backend/ops/validate_environment.py
```

脚本创建随机Compose项目名、随机测试密码和Token、随机127.0.0.1端口；不会读写原项目.env，也不访问已有Compose项目。密码只在0600临时env文件和容器环境中使用，不输出到报告。不要启用shell xtrace，不要把完整docker inspect/config或环境变量转存为公开日志。

脚本会构建镜像、启动自己的db/api、校验实际端口和持久卷、重复执行Alembic、24并发竞争同键、不同payload冲突、跨owner拒绝、事务回滚、GET不改结果、取消和ACK、重启api/db、短暂停止自己的db并检查503及恢复。配置失败关闭和日志哨兵检查也包含在内。owner隔离用DB创建另一测试owner任务，因M1仅有一个Mock身份，不代表已实现双账号登录。

结果写入backend/validation-evidence/<随机项目名>/（Git忽略），只包含脱敏断言和检查字段；任何失败以非零退出，不能算验收通过。脚本结束停止自己新建的容器，保留卷与容器供复查，不执行down -v、prune或数据库重置。临时凭据文件随后删除；需要重新运行时会创建新项目，旧项目不复用。后续清理必须核对项目标签后由操作者单独决定。

并发验收只证明Mock路径的逻辑幂等；M3需要重新设计真实发送、费用及未知交付状态，不得把当前事务内Mock调用替换为真实网络调用。

## Ubuntu 22.04 环境准备与恢复

授权的SSH终端内先运行只读检查。Docker不存在时，可由管理员使用Ubuntu源安装（不升级系统已有包、不修改安全组）：

```sh
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
```

将不含.env/.venv/凭据的backend复制到独立目录后：

```sh
cd /opt/qingshiji-m1-test/backend
sudo python3 ops/validate_environment.py
```

若Docker Hub超时，可拉取Docker官方镜像的AWS公共副本并按同版本打本地标签；不要关闭TLS校验或使用来历不明的镜像：

```sh
sudo docker pull public.ecr.aws/docker/library/postgres:17.4
sudo docker tag public.ecr.aws/docker/library/postgres:17.4 postgres:17.4
sudo docker pull public.ecr.aws/docker/library/python:3.12.10-slim
sudo docker tag public.ecr.aws/docker/library/python:3.12.10-slim python:3.12.10-slim
```

脚本正常退出后容器已停止。凭据临时文件销毁，但容器保留原配置，可通过精确项目标签恢复。先从summary.json确认项目名，手工设置PROJECT为该次随机名，再检查标签和容器名，禁止使用全局docker stop/prune：

```sh
PROJECT=qingshi-m11-替换为报告中的随机后缀
sudo docker ps -a --filter "label=com.docker.compose.project=$PROJECT" --format '{{.ID}} {{.Names}} {{.Status}}'
# 仅在确认上面只有该次验收的api/db后执行：
sudo docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" | xargs -r sudo docker start
# 检查容器状态与绑定；不导出完整inspect环境变量
sudo docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Names}} {{.Ports}} {{.Status}}'
# 完成复查后停止本项目：
sudo docker ps -q --filter "label=com.docker.compose.project=$PROJECT" | xargs -r sudo docker stop
# 可选清理已停止测试容器（保留数据库卷，删除后不能用docker start恢复）：
sudo docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" | xargs -r sudo docker rm
sudo docker volume ls --filter "label=com.docker.compose.project=$PROJECT"
```

不自动删除数据卷。需要保留恢复能力时不要执行最后的rm；若端口冲突，不停止占用方，重新运行脚本使用新随机端口。构建失败保留退出信息后重跑即可；DB故障只启动本项目db，不重置卷。脚本每次新建项目，旧结果不混入新验收。
