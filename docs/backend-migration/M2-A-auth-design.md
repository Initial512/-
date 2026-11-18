# M2-A 认证合约与兼容迁移说明

此设计对应backend/app/auth.py和追加迁移0002/0003；未修改App。

## 身份和Token

Access采用32随机字节的不透明Bearer Token，默认600秒，服务端SHA256哈希唯一索引检索；Refresh为48随机字节，同样只存SHA256。每次请求读取会话及用户状态，退出/禁用/注销即时拒绝后续请求。无需把用户ID或信任声明放进客户端Token，也没有JWT算法协商问题。此选择与原方案JWT建议不同，但保持短期Access与轮换Refresh的业务语义。

Refresh绝对30天，轮换不延长最初到期；每个成功轮换创建新会话行，旧行标rotated。所有行共享family_id和device_id。按user→session顺序加PG行锁；旧Refresh重放撤销会话族（包括新Token），其他设备不受影响。客户端需single-flight；并发重复刷新或成功响应丢失后的旧Token重试，安全结果是撤销该族并重新登录。没有容忍重放窗口。

pending_verification允许登录和GET /me，但所有AI操作必须active；disabled/deleting/deleted均拒绝认证。Argon2id参数为time_cost=2、memory_cost=19456KiB、parallelism=1，随机盐由库生成。密码12–128字符；旧错误密码与不存在用户均执行Argon2验证并返回泛化401。

## API

- POST /v1/auth/register：email/password；202 accepted，无user_id或验证密钥。相同邮箱重复响应一致，绝不替换旧密码；pending账号可重发新验证挑战。
- POST /v1/auth/verify-email：token；一次性验证，24小时有效，最多5次尝试；重发使此前同用途挑战失效。
- POST /v1/auth/login：email/password/device_id；返回access_token、refresh_token、token_type、expires_in。
- POST /v1/auth/refresh：refresh_token；返回轮换Token对。
- POST /v1/auth/logout、logout-all：当前Access鉴权，204；分别撤销当前族/全部族。
- POST /v1/auth/password/forgot：email；202泛化响应；reset挑战30分钟有效，最多5次。
- POST /v1/auth/password/reset：token/password；成功撤销所有设备会话及旧reset挑战，不自动验证邮箱。
- POST /v1/auth/password/change：current_password/password；Access鉴权，成功撤销全部会话，重新登录。
- GET /v1/me：仅返回当前id/email/status。
- DELETE /v1/me：Access + 当前password；202 deleting/retention_days。

完整机器合约见backend/openapi.json。错误使用既有统一信封，不回传输入值/原始验证异常。账号、IP各900秒窗口限流：每用途每账号/挑战/Refresh哈希8次、每直接来源IP40次；原子upsert持久化，跨worker共享。超过返回429和Retry-After；不相信X-Forwarded-For。反向代理接入前需单独设计可信代理策略。

## 邮件与数据

Mailer为可替换Protocol；默认Mock丢弃投递，没有真实网络。TestMailbox仅注入测试；容器FileTestMailbox只有ENVIRONMENT=test和MOCK_MAIL_CAPTURE=true时启用，0700私有目录/0600文件，绝无公网读取API。测试验证码不会出现在接口响应或日志。没有实际投递配置时，不应开放注册给真实用户。

注销立即锁定认证、撤销会话、消耗挑战、擦除服务器AI缓存content并保留幂等墓碑；30天后purge将邮箱置null、密码变不可用、删除挑战和会话，保留UUID墓碑。安全审计90天；过期挑战和过期会话在过期一天后可清理。管理员CLI提供purge/disable/enable，enable按照email_verified_at恢复状态，避免绕过验证。当前未自动安装全局cron，需运营安排定期purge。任何操作均不处理客户端SQLite和照片。

## 旧owner兼容

0002追加users/auth_sessions/auth_challenges/security_audit/auth_rate_limits；ai_requests只追加nullable user_id FK及索引。0003追加(user_id,operation_id)唯一约束，原(owner,operation_id)约束保留。历史行user_id=null、原owner/result/op等保持。新账号请求仅由合法Access解析出user_id，写owner=user:<UUID>。不自动把历史测试数据关联给任何真实账号。

默认AUTH_MODE=account。legacy_mock仅ENVIRONMENT=test允许，供M1原始幂等回归；与新身份无自动映射。后续真实历史归属须有显式映射与审核，再考虑移除旧owner，不直接DROP。
