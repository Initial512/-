# M1 后端骨架与接口合约实现报告

日期：2026-11-17。已完整阅读M0两份文档并核对客户端源码。M1代码与离线验证已交付；**Docker Compose和真实PostgreSQL验收尚未完成**，不能将本报告视为全部环境验收通过。停止于M1，不进入M2。

## 交付与文件清单

所有本次代码新增于 `backend/`；未修改App正式源码、UI、SQLite、营养计算或采纳逻辑。既有M0两份文档保留未修改（开始时它们已是未跟踪文件）。

- 工程：`backend/pyproject.toml`、`uv.lock`（含全部传递依赖）、`requirements.lock`（运行依赖精确版本与哈希）、`Dockerfile`、`compose.yaml`、`.env.example`、`.gitignore`、`.dockerignore`、`README.md`。
- 应用：`app/config.py`、`db.py`、`main.py`、`provider.py`、`schemas.py`。
- 迁移：`alembic.ini`、`migrations/env.py`、`migrations/versions/0001_requests.py`；生成的PostgreSQL DDL为 `contracts/initial-postgresql.sql`。
- 合约：`openapi.json`、`contracts/README.md`、`contracts/recognition-output.schema.json`。
- 原约束快照：`contracts/client-reference/{foodRecognition,portionEvidence,portionValidation,beverageEvidence,recommendation}.ts`。
- Prompt及目录：`prompts/bundle.json`，保留完整food-portion-v8、recipe-recommend-v3及嵌入few-shot；目录此前无单独版本，以提取JSON的SHA256标记。
- 工具：`scripts/{extract.mjs,recipe-fixtures.mjs,compatibility.mjs,export_openapi.py}`。
- 测试：`tests/{conftest.py,test_api.py,test_fixtures.py,test_recipe_fixtures.py,test_migration.py,fixtures.json,recipe-fixtures.json}`。
- 本报告：`docs/backend-migration/M1-report.md`。

## 实现范围

7个指定端点全部定义并实现。AI端点必须携带本地Mock测试Bearer Token；配置拒绝生产环境、非mock provider及allow_real_ai=true。生产环境无法启动此M1服务。Compose API只绑定127.0.0.1，数据库无宿主公开端口。没有真实DeepSeek实现、Key配置或出站HTTP调用代码。

SQLAlchemy持久化Mock操作及结果，唯一(owner,operation_id)约束、请求内容哈希、重复请求返回原ID，冲突409；状态查询无副作用。初始表为ai_requests，未创建健康同步表、登录业务、worker或货币账本。未来账号owner外键及attempt/ledger迁移接缝见实施方案；M1单一本地身份不能用于生产多用户。

基础限制：请求体7MiB、图片base64 6Mi字符、有效JPEG及SHA256、最长边1280、文本/历史上限、额外字段拒绝、目录版本验证。日志只允许event/request_id/status，不记录原始URL、请求头、正文或验证输入。启用uvicorn时关闭access log。M3跨进程限流、预算保护未实现。

## 实际运行命令与结果

命令以仓库根或明确的backend工作目录执行，所有测试凭据均是合成的本地Mock字符串。

| 命令/动作 | 结果 |
|---|---|
| `python3 --version`、`node --version`、`command -v uv`、`command -v docker` | 系统Python3.9.6、Node24.22.1、uv可用、Docker未找到 |
| `uv sync --project backend --python 3.12` | 首次默认缓存/安装目录权限失败；切换/tmp目录后网络DNS失败；允许下载后成功安装Python3.12.16及29个包 |
| `UV_CACHE_DIR=/tmp/qingshi-uv UV_PYTHON_INSTALL_DIR=/tmp/qingshi-python uv sync --project backend --python 3.12` | 成功；uv.lock解析33个跨平台包，安装29个本平台包 |
| `uv export --project backend --frozen --no-dev --no-emit-project --format requirements-txt --output-file backend/requirements.lock`（配置/tmp缓存） | 成功，含传递依赖哈希；Docker pip使用--require-hashes |
| `node backend/scripts/extract.mjs`、`node backend/scripts/recipe-fixtures.mjs` | 成功提取完整Prompt与合成fixture |
| `node backend/scripts/compatibility.mjs` | 最终19项断言通过（15+2多图归属+2固定食谱） |
| `node --test --disable-warning=MODULE_TYPELESS_PACKAGE_JSON health-ai-app/__tests__/food-attribution.test.ts health-ai-app/__tests__/portion-estimation.test.ts` | **25测试通过**，0失败；使用测试专用临时数据与fake transport |
| backend内 `.venv/bin/python -m compileall` 对app/migrations/tests（从根使用对应路径） | 通过 |
| backend内 `.venv/bin/ruff format app tests migrations scripts` | 12文件格式化 |
| backend内 `.venv/bin/ruff check app tests migrations scripts` | 通过 |
| backend内 `.venv/bin/pytest -q` | **33测试通过**，0失败；格式化后复跑仍33通过 |
| backend内 `PYTHONPATH=. .venv/bin/python scripts/export_openapi.py` | 导出openapi.json；不连接数据库/供应商 |
| backend内 `MOCK_ACCESS_TOKEN=<synthetic> .venv/bin/alembic upgrade head --sql` | 成功生成PostgreSQL DDL；仅SQL生成，不代表PG执行通过 |
| 本地临时SQLite的 `alembic upgrade head` | 成功；pytest另验证重复upgrade与唯一约束 |
| 本地uvicorn绑定127.0.0.1:18761 | 初次沙箱拒绝绑定，允许本地绑定后启动成功 |
| httpx请求上述本机服务 | 初次沙箱拒绝连接；允许后环境代理返回502；`trust_env=False`直连成功：live/ready=200，食谱Mock创建=202/succeeded，GET/cancel/ack=200 |
| Ctrl-C停止临时uvicorn | 正常关闭完成；无遗留服务 |
| Docker Compose build/up | **未执行：本机无docker命令** |
| `git diff --name-only` | 空；现有已跟踪生产文件无变化；新增文件尚未提交Git |

后端pytest覆盖：正常创建/持久重放、幂等冲突、鉴权、图像/参数错误、请求体限制、状态查询、queued取消和重复取消、成功后取消不抹结果、ACK与非法ACK、跨owner查询404、离线健康检查、OpenAPI、日志敏感数据、配置失败关闭、固定响应传输及迁移。pytest自动阻止所有外发socket连接；测试数据库为独立临时SQLite，不是App数据库。

## 兼容性与差异

- 固定识别fixture来自原合成few-shot，覆盖普通食物、饮料、共享菜和排除项；补充不可靠图片、旧版、非法JSON、length截断。通过真实HTTP处理链保存和回传原content/finish_reason，Node再调用原parseFoodRecognition与estimateRecognizedMeal比较固定基线。
- 多照片使用现有attributionPolicy/validateAttributionSelection断言并运行原food-attribution测试；没有把归属算法迁到Python。既有portion-estimation回归还覆盖临时SQLite、首页及日汇总。
- 食谱固定响应通过端点原样回传，原parseRecommendation验证目录ID和酒类过滤。完整Prompt和目录从原导出值取得，不手工精简。
- 首次兼容比较发现undefined自有属性与JSON省略的差异；修正比较器按JSON序列化比较，null仍保留。未修改客户端解析器或营养结果。
- OpenAPI是传输信封合约；业务content保持字符串，非法JSON/length并不在M1服务端重新解释成营养成功。消费者仍须原有解析/失败处理。结构Schema是新Prompt输出文档，跨字段约束、历史默认值和计算以客户端源码及fixture为准，不声称两套校验器完全等价。
- M1确定性Mock同步生成结果，202通常直接succeeded；不模拟真实网络dispatch/uncertain或生产计费。GET不执行任务；完成后取消保留结果，queued取消可测试；ACK不删除幂等记录。
- 接口新增UUID操作键和目录版本；未来App适配层需要提供，当前正式App不改、不切流量。
- 每日总结仍本地规则，未新增AI功能。

## 零费用与日志证据

真实DeepSeek调用次数：**0**。后端仅MockProvider，无真实HTTP实现；pytest禁止外发socket；Node检查仅导入纯函数及既有fake-transport测试。依赖安装访问软件包源，本机smoke只访问127.0.0.1，不构成AI调用。没有读取或创建真实DeepSeek Key。

日志测试以合成Token、Prompt标记和base64验证不出现敏感数据。此结论限于M1受测日志路径；生产代理/集中日志尚无验证。未配置真实支付、订阅或费用结算。

## 未验证项目及M2前阻断

1. **Docker/真实PostgreSQL**：需可用Docker环境执行compose build/up、PG在线upgrade、重启持久化和并发幂等测试。SQLite验证不能替代PG并发/锁语义。本次不能宣称M1全部自动化验收完成。
2. Docker镜像Python3.12.10与本机3.12.16尚未容器交叉验证；基础镜像按版本固定，未固定镜像摘要。全部Python依赖已锁定版本和哈希。
3. Starlette TestClient报告一条AnyIO BlockingPortal别名弃用警告；当前33测试通过，后续升级依赖前重跑锁定合约。
4. 无真机App接入、无真实模型兼容探针、无云部署/TLS/备份恢复验证；均不在本次已完成项中。
5. M2实施前需确认登录标识/找回方式、历史关联文案和离线退出政策，并完成缺失的PG环境验收。Mock Token只是开发闸门，不能作为账号认证上线。
6. 预算账本、全局并发控制、结果TTL清理及不确定请求对账留M3。M1不得公开部署，也不得启用真实付费Provider。
