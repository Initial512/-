# 香港真实 AI 小额探针：切换与暂停步骤（未执行，需所有者书面批准）

前提：生产已在迁移 0009（发送次数上限），仍为 Mock。以下命令在 ECS 上以 root 执行，
不打印 Key / Token。每一步都可在 `real-ai-status` 中核对，账本只增不改。

```sh
cd /opt/qingshiji-hk/backend
C="docker compose -p qingshi-hk -f compose.yaml -f ops/hk/compose.yaml"
CR="$C -f ops/hk/compose.deepseek.yaml"
M="python -m ops.ai_maintenance"
TU=$(docker exec qingshi-hk-db-1 psql -U qingshi -d qingshi -Atc \
  "select id from users where email = '<测试包当前登录的测试邮箱>'")   # 只用测试账号
DAY=$(TZ=Asia/Shanghai date +%F); MONTH=$(TZ=Asia/Shanghai date +%Y-%m)
REF=owner:$(date +%Y%m%d)-call1
```

## 第 1 次：Android 餐食识别（仅 recognition、仅测试账号、仅 1 次发送）
1. `$C exec -T api $M stop-dispatch`
2. 写策略文件（24 小时有效，只开 recognition）：
   ```sh
   NOW=$(date +%s); EPOCH=$(cat private-state/dispatch/epoch)
   F=private-state/deepseek-state/policy.json
   printf '{"schema":"qingshi-real-ai-policy-v1","epoch":"%s","currency":"CNY","model":"deepseek-flash","kinds":["recognition"],"reserve_nanos":2200000000,"accept_unproven_cost_bound":true,"reviewed_by":"owner","review_ref":"%s","reviewed_at":%s,"expires_at":%s}' \
     "$EPOCH" "$REF" "$NOW" "$((NOW+86400))" > $F
   chown 10001:10001 $F && chmod 600 $F
   ```
3. `$CR up -d --build api worker`（派发仍为 administrator_stop，不会发送）
4. `$CR exec -T api $M seed-cny-real --confirm-reviewed`
5. 全站额度 ¥4.40（=2×¥2.20）：
   `$CR exec -T api $M grant-budget --confirm-reviewed --operation-id $(cat /proc/sys/kernel/random/uuid) --scope global --period $MONTH --amount-nanos 4400000000 --reviewer owner --reason new_allocation_after_unknown --review-ref $REF`
6. 测试账号当日额度 ¥4.40（不设 user_daily_default，其他账号无 CNY 账户 → budget_unconfigured）：
   `$CR exec -T api $M grant-budget --confirm-reviewed --operation-id $(cat /proc/sys/kernel/random/uuid) --scope user --user-id $TU --period $DAY --amount-nanos 4400000000 --reviewer owner --reason user_topup --review-ref $REF`
7. 发送次数：识别 1 次、仅测试账号：
   `$CR exec -T api $M grant-sends --confirm-reviewed --operation-id $(cat /proc/sys/kernel/random/uuid) --kind recognition --sends 1 --user-id $TU --reviewer owner --reason probe --review-ref $REF`
8. `$CR exec -T api $M real-ai-status`：global 4.4e9/0/0；send_limits recognition user 1/0；legacy 两个账户与 unknown=1 不变。
9. `$CR exec -T api $M resume-reviewed --confirm-reviewed`；`curl https://47.76.54.27/health/ready` → provider=deepseek。
10. 手机测试包相册识别 1 次（合成餐图）。核对：succeeded、attempt=1、预留按 usage 结算、计数 1/1、余额。

## 暂停态（每次调用之后，不恢复 Mock，也不留可付费的发送额度）
- 计数用尽即自动“零发送”：之后任何识别/食谱请求在建任务前返回 503（`real_vision_slot_unavailable` /
  `real_ai_kind_disabled`），未提交、不扣费。
- 核对后再执行 `$CR exec -T api $M stop-dispatch` 作为显式暂停；策略文件 24 小时后自动失效。

## 第 2 次：AI 食谱推荐（第 1 次成功并核对后，另行批准）
1. 重写策略文件 kinds 为 `["recipe"]`，REF=owner:YYYYMMDD-call2（文件即时生效，无需重建）。
2. `grant-sends --kind recipe --sends 1 --user-id $TU --reason probe --review-ref $REF`
3. 若跨日（台北日期变化），需再给测试账号当日 `--scope user` 额度 ¥2.20 以上。
4. `resume-reviewed --confirm-reviewed` → 手机食谱推荐 1 次 → 核对 → 回到暂停态。

## 回到 Mock（仅在所有者决定时）
`$CR exec -T api $M stop-dispatch` → `$C up -d --build api worker` → `$C exec -T api $M select-mock --confirm-reviewed`
→ `$C exec -T api $M resume-reviewed --confirm-reviewed` → 删除或等待 policy.json 过期。账本、额度与发送记录全部保留。
