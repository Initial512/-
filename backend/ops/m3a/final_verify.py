"""Final same-volume check after source fixes; never opens host ports."""

import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import time

root = Path(__file__).resolve().parents[2]
stage = Path(__file__).resolve().parent
private = stage / "private-state"
artifact = private / ("final-" + secrets.token_hex(5))
artifact.mkdir(mode=0o700)
os.environ.setdefault("QINGSHI_PIP_INDEX_URL", "https://mirrors.aliyun.com/pypi/simple")
dc = [
    "docker",
    "compose",
    "--env-file",
    str(private / "test.env"),
    "-f",
    str(stage / "compose.yaml"),
]
print("Final evidence: " + artifact.name, flush=True)


def run(args):
    p = subprocess.run(args, capture_output=True, text=True)
    if p.returncode:
        (artifact / "private-failure.txt").write_text(p.stdout + "\n" + p.stderr)
        raise RuntimeError("Final safety check failed; private evidence retained")
    return p.stdout


# Keep prior ephemeral mailbox/session artifacts before API replacement.
copied = subprocess.run(
    dc + ["cp", "api:/tmp/qingshi-m3a-private.json", str(artifact / "auth-state.json")],
    capture_output=True,
)
if copied.returncode == 0:
    run(dc + ["cp", "api:/tmp/qingshi-test-mail", str(artifact / "mail")])
else:
    # A previous interrupted final check may already have replaced the API.
    # Reuse its retained private artifacts; never recreate secrets or delete them.
    prior = sorted(
        (
            p
            for p in private.glob("final*/auth-state.json")
            if p.parent != artifact and (p.parent / "mail").is_dir()
        ),
        key=lambda p: p.stat().st_mtime,
    )
    if not prior or (artifact / "auth-state.json").exists():
        raise RuntimeError(
            "No complete retained private artifacts; inspect without resetting data"
        )
    shutil.copy2(prior[-1], artifact / "auth-state.json")
    shutil.copytree(prior[-1].parent / "mail", artifact / "mail")
old_logs = run(dc + ["logs", "--no-color", "api", "worker"])
print(
    "Rebuilding only M3-A runtime images using verified dependency source", flush=True
)
try:
    output = run(dc + ["build", "api", "worker"])
    (artifact / "build.txt").write_text(output)
    run(dc + ["up", "-d", "--wait", "api"])
    # Reuse locked validation dependencies, overlay the two changed source/test files.
    output = run(
        dc
        + [
            "run",
            "--rm",
            "--no-deps",
            "-v",
            str(root / "app/queue.py") + ":/app/app/queue.py:ro",
            "-v",
            str(root / "tests/test_queue.py") + ":/app/tests/test_queue.py:ro",
            "validation",
            "python",
            "-m",
            "pytest",
            "-q",
            "tests",
        ]
    )
    (artifact / "pytest.txt").write_text(output)
    print(output, flush=True)
    run(
        dc
        + [
            "exec",
            "-T",
            "api",
            "env",
            "PYTHONPATH=/app",
            "python",
            "ops/ai_maintenance.py",
            "stop-dispatch",
        ]
    )
    run(dc + ["up", "-d", "worker"])
    time.sleep(2)
    probe = """
import json
from decimal import Decimal
from sqlalchemy import create_engine,select,func
from sqlalchemy.orm import Session
from app.config import Settings
from app.db import AIControl,AIRequest,AIAttempt,BudgetAccount,CostLedger,AIReservation
c=Settings();assert c.provider=='mock' and c.allow_real_ai is False
with Session(create_engine(c.database_url,hide_parameters=True)) as db:
    assert not db.get(AIControl,'global').dispatch_enabled
    for b in db.scalars(select(BudgetAccount)):
        totals={e:sum(db.scalars(select(CostLedger.amount).where(CostLedger.budget_id==b.id,CostLedger.event==e)),Decimal(0)) for e in ('reserve','settle','release')}
        assert b.spent_amount==totals['settle']
        assert b.reserved_amount==totals['reserve']-totals['settle']-totals['release']
    assert all(n==1 for n in db.scalars(select(func.count()).select_from(AIAttempt).group_by(AIAttempt.request_id)))
    unknown=list(db.scalars(select(AIReservation).where(AIReservation.state=='unknown')))
    assert len(unknown)==2 and all(r.actual is None and r.amount>0 for r in unknown)
    result={'ledger_balances_match_events':True,'unknown_reservations':len(unknown),'dispatch_enabled':False,
        'request_states':dict(db.execute(select(AIRequest.state,func.count()).group_by(AIRequest.state)).all())}
print(json.dumps(result))
"""
    summary = json.loads(run(dc + ["exec", "-T", "api", "python", "-c", probe]))
    inspections = {}
    for service in ("api", "worker", "db"):
        cid = run(dc + ["ps", "-q", service]).strip()
        data = json.loads(run(["docker", "inspect", cid]))[0]
        ports = data["NetworkSettings"]["Ports"] or {}
        assert all(not value for value in ports.values())
        inspections[service] = {"image": data["Image"], "ports": ports}
    (artifact / "containers.json").write_text(json.dumps(inspections, indent=2))
    values = dict(
        line.split("=", 1) for line in (private / "test.env").read_text().splitlines()
    )
    logs = old_logs + run(dc + ["logs", "--no-color", "api", "worker"])
    sensitive = [
        v for k, v in values.items() if k != "COMPOSE_PROJECT_NAME"
    ] + json.loads((artifact / "auth-state.json").read_text())["secrets"]
    for p in (artifact / "mail").glob("*.json"):
        row = json.loads(p.read_text())
        sensitive.extend([row["email"], row["token"]])
    assert all(value not in logs for value in sensitive)
    image = inspections["api"]["image"]
    metadata = run(["docker", "history", "--no-trunc", image]) + run(
        ["docker", "image", "inspect", image]
    )
    assert all(
        value not in metadata
        for key, value in values.items()
        if key != "COMPOSE_PROJECT_NAME"
    )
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
            "from pathlib import Path;assert not Path('/app/ops/m3a/private-state').exists();assert not Path('/app/.env').exists()",
        ]
    )
    run(
        [
            "docker",
            "compose",
            "--env-file",
            str(private / "test.env"),
            "-f",
            str(root / "compose.yaml"),
            "config",
            "--quiet",
        ]
    )
    summary.update(
        {
            "log_scan": True,
            "image_secret_scan": True,
            "base_compose_validated": True,
            "real_ai_calls": 0,
            "real_mail_calls": 0,
            "public_ports": [],
        }
    )
    (artifact / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary), flush=True)
finally:
    run(dc + ["stop"])
    print("only M3-A containers stopped; all volumes retained", flush=True)
