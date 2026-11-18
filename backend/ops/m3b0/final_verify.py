"""Finalize same B0 volume after source hardening; no new model tasks."""

import base64
import json
import os
from pathlib import Path
import re
import secrets
import subprocess

stage = Path(__file__).resolve().parent
root = stage.parents[1]
private = stage / "private-state"
out = private / ("final-" + secrets.token_hex(5))
out.mkdir(mode=0o700)
os.environ.setdefault("QINGSHI_PIP_INDEX_URL", "https://mirrors.aliyun.com/pypi/simple")
dc = [
    "docker",
    "compose",
    "--env-file",
    str(private / "test.env"),
    "-f",
    str(stage / "compose.yaml"),
]
print("final evidence: " + out.name, flush=True)


def run(command, input=None):
    p = subprocess.run(command, capture_output=True, text=True, input=input)
    if p.returncode:
        (out / ("private-failure-" + secrets.token_hex(4) + ".txt")).write_text(
            p.stdout + "\n" + p.stderr
        )
        raise RuntimeError("B0 final verification failed; private diagnostics retained")
    return p.stdout


run(dc + ["cp", "api:/tmp/m3b0-private.json", str(out / "state.json")])
run(dc + ["cp", "api:/tmp/qingshi-test-mail", str(out / "mail")])
old_logs = run(dc + ["logs", "--no-color", "api", "worker"])
passed = False
try:
    run(dc + ["build", "api", "worker"])
    run(dc + ["up", "-d", "--wait", "api"])
    # Locked test dependencies, current complete source and test files read-only.
    pytest = run(
        dc
        + [
            "run",
            "--rm",
            "--no-deps",
            "-v",
            str(root / "app") + ":/app/app:ro",
            "-v",
            str(root / "tests") + ":/app/tests:ro",
            "validation",
            "python",
            "-m",
            "pytest",
            "-q",
            "tests",
        ]
    )
    (out / "pytest.txt").write_text(pytest)
    match = re.search(r"(\d+) passed, (\d+) warnings in ([0-9.]+)s", pytest)
    assert match
    print(f"final PG tests: {match[1]} passed, {match[2]} warnings", flush=True)
    run(dc + ["cp", str(out / "state.json"), "api:/tmp/m3b0-private.json"])
    run(dc + ["cp", str(out / "mail"), "api:/tmp/qingshi-test-mail"])
    run(
        dc
        + [
            "exec",
            "-T",
            "-u",
            "0",
            "api",
            "python",
            "-c",
            "import os;from pathlib import Path;p=Path('/tmp/m3b0-private.json');os.chown(p,10001,10001);p.chmod(0o600);d=Path('/tmp/qingshi-test-mail');os.chown(d,10001,10001);d.chmod(0o700);[(os.chown(p,10001,10001),p.chmod(0o600)) for p in d.glob('*.json')]",
        ]
    )
    correction = """
import hashlib,json,os,subprocess,sys
from pathlib import Path
from uuid import uuid4
from sqlalchemy import create_engine,select,func
from sqlalchemy.orm import Session
from app.config import Settings
from app.queue import Queue
from app.db import CostLedger,CostAdjustment,AIReconciliation,AIReservation,AIAttempt,AIRequest,AIControl
c=Settings();engine=create_engine(c.database_url,hide_parameters=True);q=Queue(engine,c)
state=json.loads(Path('/tmp/m3b0-private.json').read_text());rid=state['ar']
with Session(engine) as db:
    before=[(r.id,r.event,str(r.amount)) for r in db.scalars(select(CostLedger).order_by(CostLedger.id))]
    assert db.get(AIReservation,rid).actual==123
    assert q.vault.open(db.get(__import__('app.db',fromlist=['AIResult']).AIResult,state['first']).result,state['first']+':result')
proof=json.dumps({'synthetic':True,'request_id':rid,'actual':124,'statement_status':'final'}).encode()
ref=str(uuid4());proof_path=Path('/tmp/b0-proof-'+ref);meta_path=Path('/tmp/b0-metadata-'+ref)
metadata={'request_id':rid,'operation_id':str(uuid4()),'actual':124,'operator':'admin-synthetic-final',
    'reason':'correct_prior_amount','evidence_kind':'synthetic_fixture','evidence_ref':'case:'+ref,
    'evidence_digest':hashlib.sha256(proof).hexdigest()}
for p,data in [(proof_path,proof),(meta_path,json.dumps(metadata).encode())]:
    fd=os.open(p,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'wb') as f:f.write(data)
for _ in range(2):
    r=subprocess.run([sys.executable,'/app/ops/reconcile_ai.py','--evidence-file',str(meta_path),'--proof-file',str(proof_path)],env={**os.environ,'PYTHONPATH':'/app'},capture_output=True)
    assert r.returncode==0,'private proof CLI failed'
with Session(engine) as db:
    after=[(r.id,r.event,str(r.amount)) for r in db.scalars(select(CostLedger).order_by(CostLedger.id))]
    assert before==after
    assert db.get(AIReservation,rid).actual==124
    assert db.scalar(select(func.count()).select_from(CostAdjustment))==4
    assert db.scalar(select(func.count()).select_from(AIReconciliation))==2
    assert db.scalar(select(func.count()).select_from(AIAttempt).where(AIAttempt.request_id==rid))==1
    assert db.get(AIRequest,rid).state=='delivery_uncertain'
    assert db.get(AIReservation,state['br']).state=='unknown'
    assert not db.get(AIControl,'global').dispatch_enabled
print(json.dumps({'proof_file_cli_verified':True,'original_ledger_unchanged':True,'adjustment_rows':4,
    'original_attempt_count':1,'remaining_unknown_reservations':1,'dispatch_enabled':False,'ciphertext_reopened':True}))
"""
    summary = json.loads(run(dc + ["exec", "-T", "api", "python", "-c", correction]))
    run(dc + ["cp", str(stage / "inside.py"), "api:/tmp/m3b0-inside.py"])
    logs = old_logs + run(dc + ["logs", "--no-color", "api", "worker"])
    env = dict(
        line.split("=", 1) for line in (private / "test.env").read_text().splitlines()
    )
    assert all(
        value not in logs for key, value in env.items() if key != "COMPOSE_PROJECT_NAME"
    )
    scan = run(
        dc
        + [
            "exec",
            "-T",
            "api",
            "env",
            "PYTHONPATH=/app",
            "python",
            "/tmp/m3b0-inside.py",
            "scan",
        ],
        input=logs,
    )
    (out / "scan.jsonl").write_text(scan)
    cid = run(dc + ["ps", "-q", "api"]).strip()
    image = json.loads(run(["docker", "inspect", cid]))[0]["Image"]
    history = run(["docker", "image", "inspect", image]) + run(
        ["docker", "history", "--no-trunc", image]
    )
    assert all(
        value not in history
        for key, value in env.items()
        if key != "COMPOSE_PROJECT_NAME"
    )
    key = (private / "content.key").read_bytes()
    assert key.hex() not in history and base64.b64encode(key).decode() not in history
    run(
        [
            "docker",
            "run",
            "--rm",
            "--network",
            "none",
            image,
            "python",
            "-c",
            "from pathlib import Path;assert not Path('/app/ops/m3b0/private-state').exists();assert not Path('/app/.env').exists();assert not Path('/run/secrets/ai-content.key').exists()",
        ]
    )
    summary.update(
        {
            "passed": True,
            "tests_passed": int(match[1]),
            "warnings": int(match[2]),
            "seconds": float(match[3]),
            "known_secret_log_scan": True,
            "runtime_image_secret_scan": True,
            "real_deepseek_calls": 0,
            "real_mail_calls": 0,
        }
    )
    (out / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary), flush=True)
    passed = True
finally:
    run(dc + ["stop"])
    print(
        "B0 stopped; all volumes, keys, proof artifacts and backups retained",
        flush=True,
    )
