#!/usr/bin/env bash
set -euo pipefail
root=/opt/qingshi-vision-ab-88635bc
run=direct-central-meal-20261203-v2-independent-dishes
study="$root/checks/$run"
reference="$root/checks/direct-central-meal-20261203-v2"
prior="$root/checks/direct-central-meal-20261203-v2-garnish"
prior_journal="$root/private-state/direct-central-meal-20261203-v2-garnish/direct-central-meal-20261203-v2-garnish.jsonl"
state="$root/private-state/$run"
secret="$root/private-state/provider/api.key"
image=sha256:f7c71357fc32737f271c4cf56c790205adca5b3aee3242769d343ffa257f5f71
case "${1:-}" in
  journal) exec sudo -n cat "$state/$run.jsonl" ;;
  digest) exec sudo -n sha256sum "$state/$run.jsonl" ;;
  proof|balance|live) ;;
  *) exit 2 ;;
esac

query='SELECT version_num FROM alembic_version; SELECT dispatch_enabled, reason, (SELECT count(*) FROM ai_requests), (SELECT count(*) FROM ai_attempts), (SELECT count(*) FROM ai_send_consumptions) FROM ai_control;'
db_snapshot() {
  sudo -n docker exec qingshi-vision-ab-88635bc-db-1 psql -X -U qingshi_ab -d qingshi_ab_run -qAt -v ON_ERROR_STOP=1 -c "$query"
}
before=$(db_snapshot)
printf 'Before\n%s\n' "$before"
[[ "$before" == $'0021\nf|administrator_stop|'* ]]
[[ "$(sudo -n stat -c '%u:%a' "$secret")" == 10001:600 ]]
[[ "$(sudo -n docker image inspect qingshi-vision-ab-runtime:88635bc --format '{{.Id}}')" == "$image" ]]
printf '%s\n' "$image" 'Isolated test key permissions: 10001:600'
container=(sudo -n docker run --rm --pull never --read-only --cap-drop ALL --security-opt no-new-privileges
  --user 10001:10001 --env PYTHONPATH=/app --env PYTHONDONTWRITEBYTECODE=1
  --mount "type=bind,src=$study,dst=/study,readonly" --mount "type=bind,src=$reference,dst=/reference,readonly"
  --mount "type=bind,src=$prior,dst=/prior,readonly"
  --mount "type=bind,src=$prior_journal,dst=/prior-journal.jsonl,readonly")
refs=(--reference /reference --prior /prior --prior-journal /prior-journal.jsonl)

"${container[@]}" --network none --entrypoint python "$image" /study/retest.py plan "${refs[@]}" | cmp - "$study/plan.json"
printf '%s\n' 'Frozen JPEG, request settings, and prior actual POSTs verified for all three cases'
if [[ "$1" == balance ]]; then
  sudo -n test ! -e "$state/$run.jsonl"
  "${container[@]}" --mount "type=bind,src=$secret,dst=/run/provider.key,readonly" -i --entrypoint python "$image" - <<'PY'
import json
from pathlib import Path
import runpy
from app.deepseek_transport import LiveHTTPSTransport

plan = json.loads(Path('/study/plan.json').read_bytes())
funds = runpy.run_path('/reference/direct-ab.py')['funds']
transport = LiveHTTPSTransport(Path('/run/provider.key'), balance_only=True)
try:
    available = funds(transport)
finally:
    transport.close()
sufficient = available >= max(plan['planningCostNanoCny'], plan['reservePerCallNanoCny'])
print(json.dumps({'available': True, 'currency': 'CNY', 'providerBalanceNanoCny': available,
                  'freshRunSlots': plan['maxCalls'], 'batchPlanningNanoCny': plan['planningCostNanoCny'],
                  'perCallReserveNanoCny': plan['reservePerCallNanoCny'],
                  'approvedMaxNanoCny': plan['totalReserveNanoCny'], 'sufficient': sufficient,
                  'completionPosts': 0}))
if not sufficient:
    raise SystemExit('The isolated balance does not cover the planned experiment and one call reserve')
PY
fi
exit_code=0
if [[ "$1" == live ]]; then
  sudo -n install -d -m 700 -o 10001 -g 10001 "$state"
  "${container[@]}" --mount "type=bind,src=$state,dst=/state" \
    --mount "type=bind,src=$secret,dst=/run/provider.key,readonly" --entrypoint python "$image" \
    /study/retest.py live "${refs[@]}" --secret-file /run/provider.key --state-dir /state || exit_code=$?
fi
after=$(db_snapshot)
printf 'After\n%s\n' "$after"
[[ "$after" == "$before" ]]
exit "$exit_code"
