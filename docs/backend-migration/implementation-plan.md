# 轻食记后端迁移实施方案 M1–M5

2026-11-17。本文全部为**设计建议**，不代表已实现、已部署或获得收费授权。事实及定位见 [M0审计](../reports/BACKEND_MIGRATION_HISTORY.md#report-m0-audit)。依据当前三个调用点、单数据库和本地采纳事务设计；不引入支付、订阅扣款或健康云同步。技术选择优先 FastAPI + PostgreSQL + Docker Compose，具体依赖版本在M1锁定并核对官方文档。

## 1. 边界与目录

移动端保留拍照/相册、压缩、本地持久化、份量校验/营养计算、局部采纳与恢复；后端接管身份、供应商密钥、Prompt拼装、任务执行、额度和短期结果。避免同时在Python重写营养算法而改变数值。服务端做安全结构校验，兼容性判断仍使用现有客户端解析链。

```text
backend/
  app/
    main.py
    api/{auth,me,ai_requests,health}.py
    core/{config,security,errors,logging}.py
    schemas/{auth,recognition,recipe,requests}.py
    db/{session,models}.py
    services/{auth,idempotency,budgets,request_service}.py
    providers/{base,deepseek,mock}.py
    prompts/{food_portion_v8,recipe_recommend_v3,catalog}/
    workers/{runner,recovery,retention}.py
  migrations/                 # Alembic，仅追加
  tests/{contracts,auth,idempotency,budgets,recovery}/
  Dockerfile
  compose.yaml
  .env.example                # 只含占位符
  ops/{backup,restore,runbook}/
  pyproject.toml
  dependency.lock
```

Compose服务：反向代理、api、worker、postgres。API和worker可用同镜像不同入口。初期用PostgreSQL持久队列与锁，不需要Redis；限流与并发不能只存在进程内。生产mock/real提供商由服务端配置，默认mock，生产网络调用还须显式启用。

## 2. PostgreSQL表设计

UUID主键、timestamptz时间、外键、CHECK与唯一约束在数据库执行；所有查询从Token解析user_id，绝不信任请求正文的所有者字段。

| 表 | 核心字段与约束 |
|---|---|
| users | id、normalized_login UNIQUE、password_hash、status、auth_version、created_at；不存健康档案 |
| auth_sessions | id、user_id FK、device_id、family_id、refresh_hash UNIQUE、expires_at、rotated_at、revoked_at、replaced_by；保留已用Token指纹识别重放 |
| auth_challenges | id、user_id、purpose、secret_hash、expires_at、consumed_at、attempts；找回/验证一次性使用 |
| ai_requests | id、user_id、operation_id、kind、payload_hash、contract_version、prompt_version、catalog_version、state、consent_version、allowed_attempts、attempt_count、lease_owner/lease_until/fence、created_at/updated_at、expires_at；UNIQUE(user_id,operation_id) |
| ai_attempts | id、request_id FK、attempt_no、state、dispatch_started_at、finished_at、provider_request_id、http_status、error_class、finish_reason；UNIQUE(request_id,attempt_no) |
| ai_results | request_id PK/FK、provider_content、model、usage_json、validation_status、expires_at、acked_at；敏感内容短存、受owner鉴权 |
| ai_payloads | request_id PK/FK、encrypted_payload或私有临时对象引用、sha256、expires_at；照片/问题仅执行所需，完成后尽快清除 |
| budget_accounts | scope(user/global)、scope_id、period_start/end、currency、limit_amount、reserved_amount、spent_amount；UNIQUE(scope,scope_id,period_start)，金额NUMERIC |
| cost_ledger | id、attempt_id FK、event_type(reserve/settle/release/adjust)、amount、currency、price_version、token分项、usage_known、created_at；唯一事件键避免重复结算 |
| provider_prices | version、model、currency、input_hit/input_miss/output单价、effective_at；缺价格则拒绝真实调用 |
| audit_events | actor、action、request_id、结果类别、时间；不记录密码/Token/照片/base64/Prompt正文 |

没有 meals、weights、health_profiles 云端同步表。ai_results是请求恢复缓存，不是云端健康记录。建议结果保留7天、输入完成后立即清除，失败待查输入最长24小时（最终期限待确认）；过期查询返回410，不自动重跑。保留去内容化幂等墓碑至少覆盖客户端最大重放期；不能因删结果而允许相同operation_id再计费。

## 3. 认证生命周期

建议首版邮箱+密码，密码使用Argon2id哈希、登录/找回限流、泛化错误防枚举；邮箱投递渠道待确定，未接通前不承诺找回功能。访问JWT建议10分钟，固定算法、issuer/audience、sub/sid/auth_version/exp；每次敏感请求核对会话撤销状态。Refresh为高熵随机串，仅哈希落库，SecureStore存客户端Refresh，Access优先内存；建议绝对30天有效，不因无限刷新无限续期。

刷新轮换事务锁住会话；旧Token重放撤销会话族。客户端刷新single-flight；刷新网络响应丢失不得无限提交旧Token，明确重新登录或实现有界且绑定同一刷新操作的安全恢复。退出撤销当前会话，改密码/找回撤销全部会话。401只允许一次刷新并用原operation_id重放业务请求；后端故障不清除本地记录。

账号与数据集关联采用M0 §5方案。关联前生成一致性快照（SQLite backup API或关闭连接后复制数据库与必要WAL，不能运行中仅复制主文件），记录行数、照片清单及哈希；原数据集留存直到校验成功。每一步有迁移日志，崩溃重入可恢复。owner关联不可在账号切换时重新猜测。

## 4. API与JSON合约

统一 `/v1`，错误 `{error:{code,message,retryable,delivery},request_id}`；delivery为not_sent/sent/uncertain。不把供应商错误正文直接交客户端。认证错误401、权限403、资源404（跨用户同样404）、幂等冲突409、过期410、限额429附Retry-After、暂不可用503。

| API | 请求与返回 |
|---|---|
| POST /auth/register | login/password → user + session（验证策略另确认） |
| POST /auth/login | login/password/device_id → access_token/refresh_token/expires_in/user |
| POST /auth/refresh | refresh_token → 新Token对 |
| POST /auth/logout | 当前会话撤销，204，重复幂等 |
| POST /auth/password/forgot、/reset | 泛化接受响应；一次性challenge+新密码 |
| GET /me | id、账号状态；无健康档案 |
| POST /ai/recognitions | operation_id、contract_version、image{mime:'image/jpeg',base64,sha256}、user_description?、intent、consent_version → 202 request_id/state |
| POST /ai/recipe-recommendations | operation_id、contract_version、catalog_version、question、history[{question,answer:{reply,picks}}]、consent_version → 202 request_id/state |
| GET /ai/requests/{id} | state、attempt_count、delivery、可用时 result{content,model,finish_reason,usage} |
| POST /ai/requests/{id}/cancel | 请求取消；若已dispatch返回uncertain或已有完成结果，不能承诺退费 |
| POST /ai/requests/{id}/ack | 本地事务落库后确认已接收，幂等；不代表立即删除幂等记录 |
| GET /me/ai-usage | 当期使用量/剩余配额；不是账单或支付接口 |
| GET /health/live、/health/ready | 进程/依赖检查，绝不调用DeepSeek |

所有创建请求携带Idempotency-Key=operation_id，header/body不一致拒绝。intent区分初识别/重识别/局部纠正/追加，均调用同一视觉合约；客户端meal_id/photo_id/revision只作本地映射或不透明关联，不据此上传整个餐食。后端禁止客户端指定任意URL、Key、模型、Prompt、输出上限。catalog_version必须与App目录匹配，版本不支持时发送前失败。

客户端通过适配层将 result 映射为现有 DeepSeekSuccess，再执行原 parseFoodRecognition→estimateRecognizedMeal→completeJob；不重复计算或更改 null/可选字段。初期保存原content便于原解析器消费，禁止服务器静默“修复”营养数字。食谱依旧客户端做ID与酒类过滤。每日总结和本地摄入调整无需新增AI接口。Key验证入口替换为登录/服务状态查询，不转发用户旧Key。

请求大小：维持6Mi字符base64上限，加有界JSON开销；服务端校验解码后的JPEG、实际尺寸/像素上限、哈希、文本与历史长度，代理和API双层限体积，禁止远程URL取图。保留客户端1280/0.7压缩，服务端不二次重编码影响识别。

## 5. 幂等、费用与并发

```mermaid
stateDiagram-v2
  [*] --> accepted: 鉴权/校验/唯一操作键
  accepted --> queued: 原子预留预算
  queued --> dispatching: worker租约与发送前持久记录
  queued --> cancelled: 确认未发送
  dispatching --> succeeded: 返回已保存
  dispatching --> failed: 已知失败
  dispatching --> delivery_uncertain: 超时/断线/进程退出
  failed --> queued: 明确允许且仍有授权与预算
  delivery_uncertain --> succeeded: 对账找到结果
```

同user+operation_id、同payload_hash返回原请求；不同payload返回409。hash包含图像哈希、线索、intent、合约/Prompt/目录版本；不含时间和Token。重传/轮询不新建attempt；用户明确再次识别才新operation_id。客户端先持久保存operation_id，不能每次网络retry换UUID。

费用账本与业务成功分开：每个attempt发送前原子锁用户及全局预算，预留保守输入上界+最大输出费用，价格未知或无法估上界则禁止发送；供应商返回usage后按实际settle，释放差额。响应解析失败仍可能已计费；usage缺失或delivery_uncertain保留预留并标记未知，不当成零元。上游无法查询时不宣称exactly-once：本地已写dispatching但未真正发出也可能保守进入uncertain，禁止租约超时直接重发。

worker用FOR UPDATE SKIP LOCKED短事务领取；网络等待不持DB锁；递增fence防旧worker覆盖结果。租约过期queued可重领，dispatching只能对账/不确定处理。供应商无幂等保证时，不能保证断电边界零重复计费；默认阻止未知重试。

初始建议：每用户1个在途AI任务、全局2个供应商并发、每用户每分钟6次创建请求（去重不计新额度）、每设备/IP额外登录限流。具体预算金额由运营确认后配置，未配置真实调用默认关闭。并发槽、预算预留、授权次数必须跨worker原子执行；重试每次都重新检查预算。全局熔断、供应商认证失败暂停、余额不足暂停、管理员总开关；关闭后仍允许查询旧结果和本地功能。食谱最多1次上游尝试，识别最多3次且不得超出本次授权；不确定状态不自动重试。限流只拒绝新发送，不造成客户端重新建任务。

## 6. 部署与运维要求（待批准执行）

HTTPS反向代理自动续证，公网仅开放80/443和受限管理入口；PostgreSQL不暴露公网。API/worker非root，镜像固定摘要/版本、只读根文件系统与必要临时卷，数据库持久卷，健康检查、资源上限、日志轮转。密钥通过受限secret文件挂载或密钥服务注入，不入Git、镜像、客户端、日志或错误响应；支持轮换与撤销。

数据库加密备份到异机，建议每日全备+WAL归档，初始目标RPO≤15分钟/RTO≤4小时，须容量测量和恢复演练证明；备份与临时AI内容的保留/删除策略一致。客户端本地数据无法由服务器备份覆盖，须独立本地一致性备份和照片清单恢复测试。

指标：排队时长、在途量、attempt数、未知费用、预算占用、401/429/5xx、解析失败、结果未ACK、磁盘和备份年龄。日志仅不透明ID及分类，禁Token和图像/健康数据。部署前检查域名、证书、网络访问、服务器资源、灾备；此次均未执行。

## 7. M1–M5任务、依赖、回滚和验收

| 阶段 | 实施任务及依赖 | 验收（默认mock、无真实费用） | 回滚 |
|---|---|---|---|
| M1 合约与基线 | 依赖M0评审；提取固定Prompt/目录版本和脱敏fixture；建后端目录、OpenAPI、mock provider、Compose开发环境；记录SQLite/照片迁移基线 | 三调用点映射完整；旧响应逐字段、营养数值/区间、归属、摄入比例与现客户端一致；空图/饮料/共享菜/截断/旧JSON覆盖；默认真实传输关闭 | 删除新后端开发环境即可；客户端未切换，无数据迁移 |
| M2 账号与本地隔离 | 依赖M1；实现Token轮换/撤销、数据集注册与显式历史关联、session generation、UI缓存清理；身份不触发识别 | A→退出→B零数据泄露；旧档案、计划、照片哈希及行数一致；关联/切换每步骤杀进程可恢复；离线可读自己的本地历史；Token重放拒绝 | 保留原库快照和迁移日志；新版本关闭账号入口但维持隔离；禁止降级旧单库App直接读取多用户数据 |
| M3 后端AI与费用保护 | 依赖M1/M2；PG队列/幂等/账本/预算/结果TTL、视觉和食谱provider适配、取消/查询/ACK、fence恢复 | 同键并发仅一逻辑任务；同键不同body409；超时/断电不重发；解析失败仍记费用；缺usage不记0；预算竞争不超额；跨用户请求404；模拟429与认证失败 | 停dispatch开关，继续结果查询；不删除账本/未知预留；退回mock环境，不能自动改为客户端统一Key直连 |
| M4 客户端迁移 | 依赖M2/M3；实现后端adapter，旧Key入口替换，所有新AI走后端；保留旧任务只读，先映射状态，不能批量重发；operation_id、request_id持久化 | 真机mock拍照/相册/重识别/单项局部采纳/追加全链；重复点击/后台/断网/杀进程/结果写库失败不重复请求；旧快照保持；每日总结和本地调整0网络；账户切换迟到响应不串户 | 功能开关暂停AI，保留本地读写与所有旧结果；已创建服务端任务继续可查询；DB仅向前迁移，不DROP新增列/表 |
| M5 上线准备与受控发布 | 依赖M1–M4验收、服务器参数与产品待确认项收敛；演练TLS、备份恢复、容量、灰度及告警，准备部署与收费探针审批清单 | 默认mock端到端通过；备份恢复达标；客户端包无统一Key；通过授权后才能执行限额真实探针和灰度，记录模型/usage/实际预算；未批准则交付可部署材料 | API关闭新请求并保留查询；回滚上一兼容镜像，数据库expand/contract兼容；暂停灰度；保留结果与账本对账，不恢复客户端共享Key |

M5批准前只准备材料，不部署、不执行真实收费。真实探针必须说明模型、图片来源、最多请求数、最大预算和停止条件；本方案不是执行授权。

## 8. 必须通过的回归矩阵

1. 新装、旧库升级、有Key但未验证、无Key、有历史、跳过引导分别进入正确页面；登录失败不清库。
2. camera/library输入沿用统计日期与时区；照片主图/缩略图/哈希及旧相对路径可读，源文件丢失不触发AI。
3. 重识别与局部纠正保留baseRevision、source_photo_id/source_job_id/candidate_index；旧响应不得覆盖新revision；多图选择与采纳/放弃一致。
4. AI完成后客户端SQLite提交失败：重新GET同结果再本地提交，不再创建供应商请求；ACK必须在提交后。
5. 发送前/后退出、取消、超时、进程崩溃、worker失联逐点注入；能证明未发送才释放预算；不确定不自动重试。
6. 账号A的照片、档案、营养计划、任务、食谱会话、缓存、错误提示不得出现在B；清除某数据集不能删除其他账号的照片。
7. 食谱目录版本/酒类过滤/最近6轮/300字符及无自动重试保持；每日小结仍规则生成。
8. 上游成功但JSON非法、length、缺usage、模型不支持、429、5xx、Key失效、预算耗尽逐项验证状态与费用；不显示伪成功。

验收证据要求：测试命令和结果、脱敏fixture版本、迁移前后数据清单、真机录屏/操作记录、恢复耗时、预算账本核对。任何未运行项标记未验证，不能以静态审计替代上线验收。
