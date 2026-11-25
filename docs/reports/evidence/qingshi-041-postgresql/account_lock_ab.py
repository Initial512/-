"""Synthetic account-deletion vs unrelated AI worker benchmark; isolated PG only."""
import argparse
import base64
import hashlib
import io
import json
import os
import statistics
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from PIL import Image
from sqlalchemy import create_engine, event, func, insert, select, text
from sqlalchemy.orm import Session

from app.ai_admin import configure_synthetic, synthetic_user_budget
from app.config import Settings
from app.db import AIPayload, AIRequest, AIReservation, AIResult, Base, BudgetAccount, CostLedger, User
from app.gateway_provider import FakeProvider
from app.queue import Queue
from app.schemas import Recognition
from app.worker import Worker

parser = argparse.ArgumentParser()
parser.add_argument('--history', type=int, default=2000)
parser.add_argument('--other-tasks', type=int, default=40)
parser.add_argument('--out', required=True)
args = parser.parse_args()
url = os.environ['QINGSHI_RELEASE_TEST_DATABASE']
if '127.0.0.1' not in url and 'localhost' not in url:
    raise SystemExit('isolated local PostgreSQL only')
backend = os.environ['BENCH_BACKEND']
schema = 'release_' + uuid4().hex[:12]
boot = create_engine(url)
with boot.begin() as db:
    db.execute(text('CREATE SCHEMA ' + schema))
boot.dispose()
engine = create_engine(url, pool_size=8, max_overflow=4,
                       connect_args={'options': '-csearch_path=' + schema})
Base.metadata.create_all(engine)
tmp = Path(tempfile.mkdtemp(prefix='qsj-release-lock-'))
key = tmp / 'content.key'
key.write_bytes(os.urandom(32))
key.chmod(0o600)
marker = tmp / 'dispatch-epoch'
marker.write_text(str(uuid4()))
cfg = Settings(environment='test', database_url=url,
               mock_access_token='synthetic-release-token-not-a-secret',
               auth_pepper='synthetic-release-pepper-at-least-32',
               content_key_file=str(key), dispatch_marker_file=str(marker),
               ai_creates_per_minute=100)
queue = Queue(engine, cfg)
configure_synthetic(engine, global_limit=10**18)
queue.authorize_empty()
now = int(time.time())
image = io.BytesIO()
Image.new('RGB', (8, 8), (20, 30, 40)).save(image, 'JPEG')
raw = image.getvalue()
encoded = base64.b64encode(raw).decode()

def recognition():
    return Recognition.model_validate({
        'operation_id': str(uuid4()), 'consent_version': 'cost-notice-v1',
        'image': {'mime': 'image/jpeg', 'base64': encoded, 'sha256': hashlib.sha256(raw).hexdigest()},
        'user_description': None,
    })

def new_user():
    uid = str(uuid4())
    with Session(engine) as db, db.begin():
        db.add(User(id=uid, email=uid + '@example.invalid', password_hash='synthetic',
                    status='active', created_at=now))
        db.flush()
        db.add(synthetic_user_budget(uid, 10**18))
    return uid

deleting_user = new_user()
other_user = new_user()
first = recognition()
queue.enqueue(first, 'recognition', deleting_user, str(first.operation_id))
assert Worker(queue, FakeProvider(), 'seed').run_one()
with Session(engine) as db:
    financial_id = db.scalar(select(AIRequest.id).where(AIRequest.user_id == deleting_user))
    before_financial = {
        'reservation': db.execute(select(AIReservation.state, AIReservation.amount, AIReservation.actual)
                                  .where(AIReservation.request_id == financial_id)).one()._asdict(),
        'ledger_count': db.scalar(select(func.count(CostLedger.id)).where(CostLedger.request_id == financial_id)),
        'user_budget': db.execute(select(BudgetAccount.limit_amount, BudgetAccount.reserved_amount,
                                         BudgetAccount.spent_amount)
                                  .where(BudgetAccount.scope == 'user', BudgetAccount.scope_id == deleting_user)).one()._asdict(),
    }
    states = ('succeeded', 'failed', 'cancelled')
    requests = []
    payloads = []
    results = []
    for index in range(args.history - 1):
        rid = str(uuid4())
        requests.append({
            'id': rid, 'owner': deleting_user, 'user_id': deleting_user, 'operation_id': str(uuid4()),
            'payload_hash': hashlib.sha256(str(index).encode()).hexdigest(), 'kind': 'recognition',
            'state': states[index % len(states)], 'prompt_version': 'synthetic', 'result': {'legacy': True},
            'acked': False, 'fence': 0, 'created_at': now - args.history + index,
            'delivery': 'sent', 'expires_at': now + 86400,
        })
        payloads.append({'request_id': rid, 'body': {'synthetic': index}, 'expires_at': now + 86400})
        results.append({'request_id': rid, 'raw_response': {'synthetic': index},
                        'result': {'synthetic': index}, 'validation_status': 'valid', 'expires_at': now + 86400})
    db.execute(insert(AIRequest), requests)
    db.execute(insert(AIPayload), payloads)
    db.execute(insert(AIResult), results)
    db.execute(text("UPDATE users SET status='deleting' WHERE id=:uid"), {'uid': deleting_user})
    db.commit()

for _ in range(args.other_tasks):
    body = recognition()
    queue.enqueue(body, 'recognition', other_user, str(body.operation_id))

metrics = []
metrics_lock = threading.Lock()
local = threading.local()
@event.listens_for(engine, 'before_cursor_execute')
def before_sql(conn, cursor, statement, params, context, many):
    state = getattr(local, 'state', None)
    if state is not None:
        state['sql'] += 1
        state['t0'] = time.perf_counter()

@event.listens_for(engine, 'after_cursor_execute')
def after_sql(conn, cursor, statement, params, context, many):
    state = getattr(local, 'state', None)
    if state is not None and 'ai_control' in statement and ' FOR ' in statement:
        state['lock_wait'] += time.perf_counter() - state['t0']
        state['locks'] += 1
        state.setdefault('lock_at', time.perf_counter())

def measure(label, fn):
    state = {'sql': 0, 'lock_wait': 0.0, 'locks': 0}
    previous = getattr(local, 'state', None)
    local.state = state
    started = time.perf_counter()
    try:
        return fn()
    finally:
        ended = time.perf_counter()
        local.state = previous
        with metrics_lock:
            metrics.append({'label': label, 'ended_at': ended, 'ms': (ended - started) * 1000,
                            'sql': state['sql'], 'locks': state['locks'],
                            'lock_wait_ms': state['lock_wait'] * 1000,
                            'lock_hold_ms': (ended - state['lock_at']) * 1000 if 'lock_at' in state else 0.0})

def delete_content():
    with Session(engine) as db, db.begin():
        db.execute(select(User).where(User.id == deleting_user).with_for_update())
        queue.delete_user_content(db, deleting_user)

start = threading.Event()
worker_started = threading.Event()
def work():
    worker = Worker(queue, FakeProvider(), 'other-account')
    completed = 0
    start.wait()
    worker_started.set()
    deadline = time.time() + 180
    while completed < args.other_tasks and time.time() < deadline:
        if measure('worker_run_one', worker.run_one):
            completed += 1
        else:
            time.sleep(0.002)
    return completed

wall_started = time.perf_counter()
with ThreadPoolExecutor(max_workers=1) as pool:
    future = pool.submit(work)
    start.set()
    assert worker_started.wait(5)
    measure('delete_terminal_history', delete_content)
    delete_finished = time.perf_counter()
    completed = future.result(timeout=180)
wall_finished = time.perf_counter()
assert completed == args.other_tasks, completed

with Session(engine) as db:
    deleted_payloads = db.scalar(select(func.count(AIPayload.request_id)).join(AIRequest, AIRequest.id == AIPayload.request_id)
                                 .where(AIRequest.user_id == deleting_user))
    deleted_results = db.scalar(select(func.count(AIResult.request_id)).join(AIRequest, AIRequest.id == AIResult.request_id)
                                .where(AIRequest.user_id == deleting_user))
    remaining_legacy = sum(value is not None for value in db.scalars(
        select(AIRequest.result).where(AIRequest.user_id == deleting_user)))
    tombstones = db.scalar(select(func.count(AIRequest.id)).where(AIRequest.user_id == deleting_user))
    other_succeeded = db.scalar(select(func.count(AIRequest.id)).where(AIRequest.user_id == other_user,
                                                                       AIRequest.state == 'succeeded'))
    after_financial = {
        'reservation': db.execute(select(AIReservation.state, AIReservation.amount, AIReservation.actual)
                                  .where(AIReservation.request_id == financial_id)).one()._asdict(),
        'ledger_count': db.scalar(select(func.count(CostLedger.id)).where(CostLedger.request_id == financial_id)),
        'user_budget': db.execute(select(BudgetAccount.limit_amount, BudgetAccount.reserved_amount,
                                         BudgetAccount.spent_amount)
                                  .where(BudgetAccount.scope == 'user', BudgetAccount.scope_id == deleting_user)).one()._asdict(),
    }
assert deleted_payloads == deleted_results == remaining_legacy == 0, (deleted_payloads, deleted_results, remaining_legacy)
assert tombstones == args.history
assert other_succeeded == args.other_tasks
assert before_financial == after_financial, (before_financial, after_financial)

def percentile(values, p):
    values = sorted(values)
    if not values:
        return None
    index = min(len(values) - 1, int((len(values) - 1) * p))
    return round(values[index], 3)
worker_metrics = [row for row in metrics if row['label'] == 'worker_run_one']
delete_metric = next(row for row in metrics if row['label'] == 'delete_terminal_history')
result = {
    'backend': backend,
    'schema': schema,
    'terminal_history': args.history,
    'other_tasks': args.other_tasks,
    'delete': delete_metric,
    'worker': {
        'calls': len(worker_metrics),
        'lock_wait_p50_ms': percentile([m['lock_wait_ms'] for m in worker_metrics], .5),
        'lock_wait_p95_ms': percentile([m['lock_wait_ms'] for m in worker_metrics], .95),
        'lock_wait_sum_ms': round(sum(m['lock_wait_ms'] for m in worker_metrics), 3),
        'run_p50_ms': percentile([m['ms'] for m in worker_metrics], .5),
        'run_p95_ms': percentile([m['ms'] for m in worker_metrics], .95),
    },
    'delete_wall_s': round(delete_finished - wall_started, 4),
    'total_wall_s': round(wall_finished - wall_started, 4),
    'other_completed_per_s': round(completed / (wall_finished - wall_started), 3),
    'completed_during_delete_window': sum(1 for m in worker_metrics if m['ended_at'] <= delete_finished),
    'integrity': {'tombstones': tombstones, 'other_succeeded': other_succeeded,
                  'payloads': deleted_payloads, 'results': deleted_results,
                  'legacy_results': remaining_legacy, 'financial_unchanged': before_financial == after_financial},
}
Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=2, default=str))
print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
engine.dispose()
with boot.begin() as db:
    db.execute(text('DROP SCHEMA ' + schema + ' CASCADE'))
boot.dispose()
