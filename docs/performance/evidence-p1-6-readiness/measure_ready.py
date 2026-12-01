"""Count SQL per /health/ready probe on a PostgreSQL database migrated to 0020.

Run with cwd = the backend directory under test:
  python measure_ready.py <database_url> <server_log> <db_name> <label>

App SQL: SQLAlchemy before_cursor_execute on the app engine.
Server SQL: PostgreSQL log_statement=all entries tagged db=<db_name>. Both
simple ("statement:") and extended ("execute <name>:") protocol entries are
counted, so parameterised driver type lookups are included.
"""

import asyncio
import json
import os
import re
import sys
import tempfile

import httpx
from sqlalchemy import event

sys.path.insert(0, os.getcwd())
from app.config import Settings  # noqa: E402
from app.content_vault import ContentVault  # noqa: E402
from app.main import create_app  # noqa: E402

url, server_log, db_name, label = sys.argv[1:5]
CONSECUTIVE, CONCURRENT = 10, 16
ENTRY = re.compile(r"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+ \S+ \[\d+\] db=(\S*) (\w+):  (.*)$")
LOGGED = re.compile(r"^(?:statement|execute [^:]*): (.*)$", re.S)
TRANSACTION = {"BEGIN", "COMMIT", "ROLLBACK"}

tmp = tempfile.mkdtemp()
key = os.path.join(tmp, "health.key")
with open(key, "wb") as fh:
    fh.write(bytes(range(32)))
os.chmod(key, 0o600)
cfg = Settings(
    environment="test",
    database_url=url,
    auth_mode="account",
    provider="mock",
    auth_pepper="isolated-synthetic-p16-lab-pepper-000000",
    mock_access_token="synthetic-p16-token",
)
app = create_app(cfg)
app.state.health_sync.vault = ContentVault(key)
cfg.environment = "production"  # same switch the readiness tests use

app_sql = []
event.listen(
    app.state.engine,
    "before_cursor_execute",
    lambda _c, _cur, stmt, *_: app_sql.append(" ".join(stmt.split())),
)


def server_statements(start):
    with open(server_log, "rb") as fh:
        fh.seek(start)
        lines = fh.read().decode("utf-8", "replace").splitlines()
    entries = []
    for line in lines:
        match = ENTRY.match(line)
        if match:
            entries.append(list(match.groups()))
        elif entries:  # continuation of a multi-line statement
            entries[-1][2] += "\n" + line
    out = []
    for db, level, body in entries:
        logged = LOGGED.match(body)
        if db == db_name and level == "LOG" and logged:
            out.append(" ".join(logged.group(1).split()))
    return out


async def phase(name, n, concurrent):
    app_sql.clear()
    start = os.path.getsize(server_log)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://probe") as c:
        if concurrent:
            rs = await asyncio.gather(*(c.get("/health/ready") for _ in range(n)))
        else:
            rs = [await c.get("/health/ready") for _ in range(n)]
    await asyncio.sleep(0.5)
    server = server_statements(start)
    app_set = set(app_sql)
    kinds = {"app": [], "transaction": [], "pool_ping": [], "driver_dialect": []}
    for stmt in server:
        if stmt.upper() in TRANSACTION:
            kinds["transaction"].append(stmt)
        elif stmt == ";":
            kinds["pool_ping"].append(stmt)
        elif stmt in app_set:
            kinds["app"].append(stmt)
        else:
            kinds["driver_dialect"].append(stmt)
    non_tx = len(server) - len(kinds["transaction"])
    return {
        "phase": name,
        "probes": n,
        "statuses": sorted({r.status_code for r in rs}),
        "bodies": sorted({r.text for r in rs}),
        "app_sql_total": len(app_sql),
        "app_sql_per_probe": round(len(app_sql) / n, 2),
        "server_total": len(server),
        "server_excluding_transaction": non_tx,
        "server_by_kind": {k: len(v) for k, v in kinds.items()},
        "server_transaction_detail": {s: kinds["transaction"].count(s) for s in sorted(set(kinds["transaction"]))},
        "server_driver_dialect_statements": sorted(set(kinds["driver_dialect"])),
        "app_sql_distinct": sorted(app_set),
    }


async def main():
    results = [
        await phase("cold", 1, False),
        await phase("consecutive", CONSECUTIVE, False),
    ]
    readiness = getattr(app.state, "readiness", None)
    if readiness is not None:  # jump past the TTL so the burst hits a refresh
        later = readiness.clock() + 3600
        readiness.clock = lambda: later
    results.append(await phase("concurrent_after_expiry", CONCURRENT, True))
    print(json.dumps({"label": label, "cache": readiness is not None, "results": results}, ensure_ascii=False, indent=1))


asyncio.run(main())
app.state.engine.dispose()
