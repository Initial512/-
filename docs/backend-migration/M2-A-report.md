# 轻食记 M2-A：账号认证后端交付报告

日期：2026-11-17（Asia/Taipei）。**账号后端已实现，并完成隔离服务器验收。停止于M2-A，未进入M2-B或M3。** 正式App、客户端SQLite、照片、营养计算和采纳逻辑均未修改；真实DeepSeek与真实邮件调用为零。

## 1. 交付范围与文件

已阅读M0、M1、M1.1及原实施方案，并核对现有后端。新增/主要修改：

- `backend/app/auth.py`：注册、验证、登录、Access/Refresh、会话撤销、密码恢复/修改、注销、限流和审计。
- `backend/app/auth_schemas.py`、`mail.py`：认证Pydantic合约及可替换Mock邮件接口。
- `backend/app/db.py`、`migrations/versions/0002_auth.py`、`0003_user_idempotency.py`：新增账号表及owner兼容迁移。
- `backend/app/main.py`、`config.py`、`schemas.py`：身份依赖、失败关闭、配置脱敏、就绪检查和统一错误。
- `backend/pyproject.toml`、`uv.lock`、`requirements.lock`、`requirements-test.lock`：锁定Argon2及全部传递依赖/哈希。
- `backend/Dockerfile`、`compose.yaml`、`.env.example`：runtime/validation分阶段构建、仅本机绑定、账号默认鉴权、隔离邮件捕获开关。
- `backend/tests/test_auth.py`及既有测试/fixture配置：账号安全测试和显式M1兼容回归。
- `backend/ops/validate_auth_environment.py`、`validate_auth_inside.py`、`auth_maintenance.py`、`M2-A-runbook.md`：真实PG验收、HTTP/恢复测试、管理员维护命令。
- `backend/README.md`、`openapi.json`、`scripts/export_openapi.py`：当前运行说明及OpenAPI。
- [认证与迁移说明](M2-A-auth-design.md)、本报告及[evidence/M2-A](evidence/M2-A/qingshi-m2a-8c15660e53/summary.json)。

没有修改已发布的0001迁移；当前仓库新增后端及文档尚未提交Git。

## 2. 数据库模型

使用SQLAlchemy和PostgreSQL；时间字段为UTC epoch秒，标识为UUID字符串。以下均已实现，精确字段见db.py及追加迁移。

| 表 | 字段及约束 |
|---|---|
| users | id主键、规范化email唯一且允许注销后null、Argon2id password_hash、status CHECK、created_at、email_verified_at、delete_after |
| auth_sessions | id、user_id FK、family_id、device_id、唯一access_hash/refresh_hash、两类到期时间、rotated/revoked；user/family索引 |
| auth_challenges | id、user_id FK、purpose、token_hash、expires、attempts、consumed；只存完整挑战的SHA256 |
| security_audit | id、可空user_id FK、固定event代码、created_at；不存密码、邮箱、Token或密钥正文 |
| auth_rate_limits | HMAC后的用途/来源或主体键、900秒窗口、次数；原子upsert跨进程计数 |
| ai_requests（扩展） | 保留owner及原唯一约束；追加nullable user_id FK/索引；0003追加(user_id,operation_id)唯一约束 |

账号状态：pending_verification、active、disabled、deleting、deleted（匿名墓碑）。管理员CLI可禁用/恢复；恢复按email_verified_at决定active或pending，不绕过邮箱验证。

旧数据不自动认领：历史user_id保持null，原owner/result/op等不变。新任务由服务器鉴权得到user_id，写owner=`user:<UUID>`。默认AUTH_MODE=account拒绝旧Mock Token；legacy_mock只能在ENVIRONMENT=test显式开启，供M1回归，不与真实身份混用。

## 3. API与OpenAPI

完整定义：[backend/openapi.json](../../backend/openapi.json)。错误沿用`{request_id,error:{code,message,retryable,delivery}}`；不会回传验证输入或数据库参数。已声明的Pydantic请求正文禁止额外字段，任务不接收user_id。

| API | 行为 |
|---|---|
| POST /v1/auth/register | 邮箱/密码；202泛化accepted，不返回用户ID或验证密钥；重复注册不覆盖原密码；pending重复注册可重发验证 |
| POST /v1/auth/verify-email | 一次性token；成功激活邮箱 |
| POST /v1/auth/login | 邮箱/密码/device_id；签发Token对；pending可登录读取/me |
| POST /v1/auth/refresh | 轮换Token对；旧Refresh重放触发会话族撤销 |
| POST /v1/auth/logout | Access鉴权，撤销当前设备会话族 |
| POST /v1/auth/logout-all | Access鉴权，撤销全部设备会话 |
| POST /v1/auth/password/forgot | 202泛化accepted；不区分未知邮箱 |
| POST /v1/auth/password/reset | 挑战token+新密码；撤销全部旧会话，不自动验证邮箱 |
| POST /v1/auth/password/change | 当前密码+新密码；撤销全部旧会话，需重新登录 |
| GET /v1/me | 从Access会话返回当前id/email/status |
| DELETE /v1/me | Access+当前密码；202注销处理中及30天保留策略 |

Mock AI接口和业务JSON保持不变，身份默认改为真实账号。pending邮箱对全部AI操作返回403；disabled/deleting/deleted不能继续认证。跨账号任务查询/采纳相关ack/cancel统一404；不同账号可使用同一operation_id，同账号重放保持结果。

## 4. 密码、Token、限流和邮件

Argon2id参数：time_cost=2、memory_cost=19456KiB、parallelism=1；密码12–128字符。登录未知用户仍执行虚拟Argon2验证，错误密码/不存在用户使用相同401；重复注册和忘记密码使用泛化响应。

Access为32随机字节的不透明Bearer Token，默认600秒；Refresh为48随机字节，绝对30天，轮换不延长原到期；临近Refresh到期的Access也受绝对到期约束。两者数据库仅存SHA256。**与原JWT设计建议的差异**：本阶段采用可立即撤销的不透明Token，每次读取服务器会话和账号状态；客户端仍只使用Bearer合约，不可信任或自行解析user_id。

PG刷新按user→session加行锁。每次成功创建同family的新会话行，旧行标rotated；重放旧Refresh撤销整个family，新Token也失效。两个并发刷新结果为200/401，但最终该族被撤销；其他设备不受影响。网络成功响应丢失后重试旧Refresh也采用此保守策略，客户端必须single-flight，必要时重新登录。

验证挑战24小时、重置挑战30分钟，一次性、最多5次尝试；同用途重发使旧挑战失效。每用途/主体900秒最多8次，直接来源IP最多40次，覆盖登录、注册/验证、忘记/重置、刷新及敏感修改；429附Retry-After。来源只取直接peer，不相信X-Forwarded-For；未来代理需要可信代理配置。

Mailer为可替换接口。默认Mock丢弃内容，无真实投递网络；只有隔离ENVIRONMENT=test且MOCK_MAIL_CAPTURE=true时写容器私有0700目录、0600文件。没有公网验证码/密钥读取API。测试使用注入邮箱或容器内私有文件取密钥，不把密钥放进接口响应/日志/报告。配置与SQL异常隐藏输入参数。

## 5. 注销与维护策略

DELETE立即设置deleting，撤销会话、消耗挑战、清除本账号服务器AI缓存结果并保留操作墓碑；账号无法继续登录。30天后由`auth_maintenance.py purge`匿名化email/password、删除会话和挑战，保留UUID墓碑及必要审计。审计保留90天；过期挑战/会话可于到期一天后清理。管理员disable/enable也会撤销会话。

**未安装全局定时任务**：提供明确维护命令与测试，正式运行前需安排周期purge及备份过期策略。30天清理在测试中以注入时钟验证，没有等待真实30天；不声称已验证90天自然运行。无取消注销/恢复注销账号接口。所有操作只涉及服务端账号/请求缓存，不接触移动端SQLite或照片。

## 6. 实际测试命令与结果

| 命令/动作 | 结果 |
|---|---|
| 使用/tmp缓存的`uv sync --project backend --python 3.12` | 成功安装锁定argon2-cffi23.1.0及绑定依赖 |
| `uv export --frozen ...`分别导出运行/测试requirements | 成功，版本和哈希明确；Docker安装启用--require-hashes |
| backend内`.venv/bin/pytest -q` | **50 passed、1 skipped**；唯一skip是PG行锁并发刷新；证据local/pytest.txt |
| backend内`.venv/bin/ruff check app tests migrations ops` | 通过；证据local/ruff.txt |
| `node backend/scripts/compatibility.mjs` | 19项客户端Prompt/识别营养/多图归属/食谱兼容断言通过 |
| backend内`PYTHONPATH=. .venv/bin/python scripts/export_openapi.py` | OpenAPI成功导出 |
| SCP至独立m2a-auth-release目录 | 首次连接被远端关闭导致上传失败；重试成功，未触及M1目录/卷 |
| 服务器`sudo env QINGSHI_PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple python3 -u ops/validate_auth_environment.py` | 两轮隔离测试均通过；最终项目qingshi-m2a-8c15660e53 |
| validation容器`python -m pytest -q tests` | **51 passed，0 skipped，0 failed，20.88秒**；含真实PG并发刷新 |
| 真实容器HTTP阶段baseline/restart/outage/recovery | 全部通过；详见jsonl证据 |
| 敏感日志容器内扫描 | 密码、Token、邮箱验证密钥及邮箱均未发现，导出仅通过标记 |

服务器测试有8条非失败警告：Starlette/AnyIO弃用、Pydantic repr字段元数据警告、非root测试容器无法写pytest缓存。无测试失败，不将警告隐藏为零。

## 7. PostgreSQL与服务器实测

目标Ubuntu22.04开发ECS，Docker/Compose沿用M1.1。测试运行于`/opt/qingshiji-m1-test/m2a-auth-release/backend`，并创建独立随机Compose项目/卷/凭据/端口。**没有升级、清空或删除旧M1卷**；迁移保留证明使用新隔离数据库中实际0001旧表及历史行，而非声称原卷已升级。

- 建0001，写入legacy-m2a-evidence历史行，再升级head到0003并重复upgrade。
- 旧id/owner/op/hash/result保持，user_id仍null；证据legacy-preserved.txt。
- 注册/验证/重置/注销、尝试限制、Token到期、密码修改撤销及双用户隔离在真实PG独立schema测试。
- 并发Refresh实测200/401，新Token因重放撤销；不是SQLite模拟结论。
- 两个真实HTTP账号可用同一操作键创建不同任务；跨账号GET404，同账号重放结果稳定。
- 模拟刷新成功响应丢失，再重放旧Refresh得到401；这是应用层响应丢弃模拟，不是破坏SSH或全局网络。
- 实际restart API/PG后，Access、Refresh、用户和任务仍可用；实际停止PG后live200、ready/me/任务503，恢复后原会话可刷新。
- 实际inspect检查API只绑定127.0.0.1:36347；DB5432无宿主映射。安全组未修改，未开放公网注册。
- 最终测试容器已停止，卷和测试schema保留。原有SSH/备份/代理服务的最终检查另见final-state.txt。

## 8. 兼容性与限制

旧M1幂等/响应fixture和识别业务语义保留；旧Mock鉴权只在显式隔离测试启用。真实账号默认无法读取或认领旧M1任务。没有实现健康数据云同步、App账号UI、本地多账号隔离、真实AI或费用账本。

真实邮件服务、生产HTTPS、云安全组控制台审计、真实用户投递、密码泄露库检查、大规模负载、异机备份/恢复、自然时间长期清理均未验证。这里不是公网或生产发布授权。没有MFA/第三方登录扩展，不属于本阶段交付。

## 9. M2-B依赖与准入事项

M2-A服务端与隔离PG验收已完成，可供审核。M2-B开始前仍需用户明确授权并确定本地数据集隔离、旧历史关联与退出/切换账号规则；必须实现SecureStore存储、single-flight刷新、重放撤销后的重新登录流程，不能把登录当健康云同步。

真实用户使用前还需配置获批的真实邮件、HTTPS、可信代理限流、周期purge与备份保留规则，并核对阿里云安全组。本文没有批准或执行这些后续上线操作。

**真实DeepSeek/真实邮件/短信调用均为0。已停止M2-A测试资源，等待审核，不进入M2-B或M3。**
