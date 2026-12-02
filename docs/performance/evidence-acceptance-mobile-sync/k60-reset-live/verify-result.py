from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parent
client = [json.loads(line) for line in (root / 'client-sqlite.jsonl').read_text().splitlines()]
server = (root / 'server-watch-sanitized.txt').read_text().splitlines()
requests = [json.loads(line) for line in server if line.startswith('{')]
snapshots = dict(line.split('=', 1) for line in server if '=' in line and not line.startswith('{'))
before, after = (json.loads(snapshots[name]) for name in ('before_deadline', 'after_observation'))
first, second = requests
initial, complete = client
assert [row['status'] for row in requests] == [429, 200]
assert first['injected'] and not second['injected']
assert first['retry_after_seconds'] == 30
assert first['operation_id'] == second['operation_id'] == initial['operationId']
assert initial['resetPending'] == 2 and initial['generation'] == 1
assert complete['operationId'] is None and complete['resetPending'] == complete['retryAtMs'] == 0
assert complete['generation'] == 2
assert before['requests'] == 1 and after['requests'] == 2
server_deadline = first['response_ms'] + first['retry_after_seconds'] * 1000
assert before['observed_ms'] < server_deadline == before['server_deadline_ms'] == after['server_deadline_ms'] < second['received_ms']
assert after['observed_ms'] - second['response_ms'] >= 60_000
confirmed_from, confirmed_to = (int(line) for line in
    (root / 'successful-confirm-device-ms.txt').read_text().splitlines())
assert confirmed_from <= confirmed_to <= initial['recordedAtMs'] < initial['retryAtMs'] < complete['recordedAtMs']
final = (root / 'server-final-sanitized.txt').read_text().splitlines()
final_requests = [json.loads(line) for line in final if line.startswith('{')]
final_fields = dict(line.split('=', 1) for line in final if '=' in line and not line.startswith('{'))
assert final_requests == requests
assert final_fields['live_reset_events'] == '2'
assert final_fields['generation'] == '2'
assert final_fields['health_records'] == '0'
assert final_fields['reset_receipts'] == '1'
receipts = [line.split('|') for line in final if '|' in line]
assert receipts == [[first['operation_id'], '2', str(second['response_ms'] // 1000)]]
regex = r'user=(\d+) CE=(ce-\d+) DE=(de-\d+) installed=(\w+) enabled=(\d+)'
previous_users = re.findall(regex, (root / 'device-before.txt').read_text())
restored_users = re.findall(regex, (root / 'device-restored.txt').read_text())
assert [row[0] for row in previous_users] == ['0', '11', '12']
assert previous_users == restored_users
assert 'restored_apk_sha256=9e25a24562c10e457fff082d57ca3926e81263fba4edac33a24fc462f14c3c16' in (root/'device-restored.txt').read_text()
shanghai = timezone(timedelta(hours=8))
def date(ms): return datetime.fromtimestamp(ms/1000, shanghai).isoformat(timespec='milliseconds')
print(f"operation_id={first['operation_id']}")
print(f"server_429_at={date(first['response_ms'])}")
print(f"device_429_handled={date(initial['retryAtMs'] - 30000)}")
print(f"device_retry_deadline={date(initial['retryAtMs'])}")
print(f"server_retry_received={date(second['received_ms'])}")
print(f"server_retry_response={date(second['response_ms'])}")
print(f"server_minus_device_deadline_raw_ms={second['received_ms']-initial['retryAtMs']}")
print(f"same_server_clock_margin_ms={second['received_ms']-server_deadline}")
print(f"device_completion={date(complete['recordedAtMs'])}")
print(f"after_success_observed_ms={after['observed_ms']-second['response_ms']}")
