"""Benchmark a fresh, local synthetic PostgreSQL database. Run from backend/."""
import argparse
from contextlib import nullcontext
import json
import math
import os
from pathlib import Path
from time import perf_counter_ns
from types import SimpleNamespace
from unittest.mock import patch

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.dialects.postgresql import dialect

from app import queue

NOW = 1_800_000_000
CANDIDATES = {
    "finished": "CREATE INDEX batch8_finished ON ai_attempts(finished_at)",
    "started": "CREATE INDEX batch8_started ON ai_attempts(started_at)",
    "price": "CREATE INDEX batch8_price ON ai_reservations(price_version)",
    "request_state": "CREATE INDEX batch8_request_state ON ai_requests(state, reconciled_at, error_code)",
    "finished_cover": "CREATE INDEX batch8_finished_cover ON ai_attempts(finished_at) INCLUDE(request_id) WHERE finished_at IS NOT NULL",
}
REQUESTS = """
INSERT INTO ai_requests (id,owner,user_id,operation_id,payload_hash,kind,state,prompt_version,acked,
                         created_at,error_code,delivery,reconciled_at)
SELECT 'r'||i,'fixture','u'||(i%500),'op'||i,'fixture','recognize_photo',
       CASE WHEN i=1 THEN 'dispatching' WHEN i > :history THEN 'queued'
            WHEN i%20=3 OR i IN (4,5,6) THEN 'delivery_uncertain' ELSE 'succeeded' END,
       'fixture',false,:now-i*60,
       CASE WHEN i%20=3 OR i=4 OR i=6 THEN 'lease_expired_uncertain'
            WHEN i=5 THEN 'cancel_after_dispatch' END,
       CASE WHEN i > :history THEN 'not_sent' ELSE 'sent' END,
       CASE WHEN i=6 OR (i%20=3 AND i%40=23) THEN :now-1 END
FROM generate_series(1,:history+16) n(i)
"""
ATTEMPTS = """
INSERT INTO ai_attempts (id,request_id,attempt_no,fence,state,started_at,finished_at)
SELECT 'a'||i,'r'||i,1,1,
       CASE WHEN i=1 THEN 'dispatching' WHEN i%20=3 OR i IN (4,5,6)
            THEN 'delivery_uncertain' ELSE 'succeeded' END,
       :now-i*60,CASE WHEN i=1 THEN NULL WHEN i IN (3,5,6) THEN :now-1
                      WHEN i=4 THEN :now-180 ELSE :now-i*60+3 END
FROM generate_series(1,:history) n(i)
"""
RESERVATIONS = """
INSERT INTO ai_reservations (request_id,price_version,user_budget_id,global_budget_id,amount,state,actual)
SELECT 'r'||i,CASE WHEN i%20=0 THEN 'older' WHEN i%5=3 THEN 'paid' ELSE 'synthetic-v1' END,
       'u'||(i%500),'global',10,
       CASE WHEN i=1 OR i > :history THEN 'held' WHEN i%20=3 OR i IN (4,5,6)
            THEN 'unknown' ELSE 'settled' END,
       CASE WHEN i<=:history AND i NOT IN (1,4,5,6) AND i%20!=3 THEN 4 END
FROM generate_series(1,:history+16) n(i)
"""


def seed(conn, size):
    def run(sql):
        conn.exec_driver_sql(sql.replace(":now", str(NOW)).replace(":history", str(size)))

    run("""INSERT INTO users(id,password_hash,status,created_at)
        SELECT 'u'||i,'fixture','active',0 FROM generate_series(0,499) n(i)""")
    run("""INSERT INTO provider_prices(version,provider,model,currency,synthetic,input_hit,input_miss,output,input_cap)
        VALUES ('synthetic-v1','fixture','fixture','CNY',true,0,1,1,1000),
               ('paid','fixture','fixture','CNY',false,0,1,1,1000),
               ('older','fixture','fixture','CNY',true,0,1,1,1000)""")
    run("""INSERT INTO budget_accounts(id,scope,scope_id,currency,limit_amount,reserved_amount,spent_amount)
        SELECT 'u'||i,'user','u'||i,'CNY',1000000,0,0 FROM generate_series(0,499) n(i)
        UNION ALL SELECT 'global','global','global','CNY',100000000,0,0""")
    run(REQUESTS)
    run(ATTEMPTS)
    run(RESERVATIONS)
    run("""INSERT INTO ai_payloads(request_id,body,expires_at)
        SELECT 'r'||i,'{}'::json,:now+100 FROM generate_series(:history+2,:history+16) n(i)""")
    run("""INSERT INTO cost_ledger(id,request_id,attempt_id,budget_id,event,amount,price_version,created_at)
        SELECT 'ledger-'||r.request_id,r.request_id,'a'||substr(r.request_id,2),'global','reserve',r.amount,r.price_version,:now
          FROM ai_reservations r WHERE CAST(substr(r.request_id,2) AS int)<=:history""")
    run("ANALYZE")


def statements():
    """Capture actual ORM statements, stopping before any domain write or send."""
    class DispatchCaptured(Exception):
        pass

    class Capture:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return None

        def begin(self):
            return nullcontext()

        def scalar(self, statement):
            if self.phase == "claim":
                name = "claim_active" if "claim_active" not in sql else "claim_candidate"
                sql[name] = compile_sql(statement)
                return 0 if name == "claim_active" else None
            if self.phase == "anomaly":
                sql["anomaly"] = compile_sql(statement)
                return 0
            return NOW + 60

        def get(self, *_args):
            return SimpleNamespace(status="active")

        def execute(self, statement):
            sql["dispatch_active"] = compile_sql(statement)
            raise DispatchCaptured

    def compile_sql(statement):
        return str(statement.compile(dialect=dialect(), compile_kwargs={"literal_binds": True}))

    cfg = SimpleNamespace(content_key_file="", provider="mock", global_concurrency=4,
                          lease_seconds=180, real_ai_unknown_window_seconds=3600,
                          real_ai_unknown_stop_threshold=100)
    service = queue.Queue(None, cfg, clock=lambda: NOW)
    sql = {}
    capture = Capture()
    with patch.object(queue, "Session", return_value=capture), patch.object(service, "control"):
        capture.phase = "claim"
        service.claim("fixture-worker")
        capture.phase = "dispatch"
        with patch.object(service, "owned", return_value=SimpleNamespace(id="r1", user_id="u1")), patch.object(service, "prepare_dispatch"):
            try:
                service.dispatch("r1", 1, "fixture-worker")
            except DispatchCaptured:
                pass
        capture.phase = "anomaly"
        service.real_anomaly_stop(capture)
    assert set(sql) == {"claim_active", "claim_candidate", "dispatch_active", "anomaly"}
    return sql


def digest(conn):
    tables = ["ai_requests", "ai_attempts", "ai_reservations", "cost_ledger", "provider_prices", "budget_accounts"]
    return {
        table: conn.exec_driver_sql(
            f"SELECT count(*), md5(string_agg(md5(row_to_json(t)::text), '' ORDER BY {key})) FROM {table} t"
        ).one()._asdict()
        for table, key in zip(tables, ["id", "id", "request_id", "id", "version", "id"])
    }


def indexes(conn):
    return {entry["name"]: entry["column_names"]
            for entry in inspect(conn).get_indexes("ai_attempts")}


def check_ledger_guard(conn):
    with conn.begin_nested() as probe:
        try:
            conn.exec_driver_sql("UPDATE cost_ledger SET amount = amount + 1 WHERE id = 'ledger-r1'")
        except IntegrityError as error:
            assert error.orig.sqlstate == "23000"
            probe.rollback()
            return error.orig.sqlstate
        raise AssertionError("existing ledger row was writable")


def benchmark(conn, sql, *, samples):
    queries = {}
    for name, statement in sql.items():
        durations = []
        for i in range(samples + 12):
            start = perf_counter_ns()
            rows = conn.exec_driver_sql(statement).all()
            if i >= 12:
                durations.append((perf_counter_ns() - start) / 1e6)
        durations.sort()
        plan = conn.exec_driver_sql("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement).scalar_one()
        value = [row[0] for row in rows] if name == "claim_candidate" else [list(row) for row in rows]
        queries[name] = {
            "sql": statement, "result": value,
            "ms": [round(durations[math.ceil(samples * p) - 1], 5) for p in (0.5, 0.95)],
            "explain": plan[0],
        }
    return queries


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--size", type=int, required=True)
    parser.add_argument("--probes", action="store_true")
    parser.add_argument("--upgrade", default="0009")
    parser.add_argument("--samples", type=int, default=100)
    options = parser.parse_args()
    url = os.environ["QINGSHI_BATCH8_PG"]
    engine = create_engine(url, connect_args={"prepare_threshold": None},
                           execution_options={"no_parameters": True})
    prefix = f"qingshi_b8_{options.size}"
    assert engine.url.database in {prefix, f"{prefix}_final", f"{prefix}_final_retry"}
    assert engine.url.host is None and engine.url.query["host"].startswith("/private/tmp/qingshi-b8-")
    os.environ["DATABASE_URL"] = url
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0009")
    sql = statements()
    with engine.begin() as conn:
        assert conn.exec_driver_sql("SELECT count(*) FROM ai_attempts").scalar_one() == 0
        seed(conn, options.size)
        result = {"server": conn.exec_driver_sql("SHOW server_version").scalar_one(),
                  "size": options.size, "samples": options.samples, "warmup": 12,
                  "digestBefore": digest(conn), "indexesBefore": indexes(conn), "cases": {}}
        result["cases"]["0009"] = benchmark(conn, sql, samples=options.samples)
        if options.probes:
            for name, index in CANDIDATES.items():
                with conn.begin_nested() as probe:
                    conn.exec_driver_sql(index)
                    result["cases"][name] = benchmark(conn, sql, samples=options.samples)
                    probe.rollback()
            with conn.begin_nested() as probe:
                conn.exec_driver_sql(CANDIDATES["finished"])
                conn.exec_driver_sql(CANDIDATES["started"])
                source = "ai_requests.id IN (SELECT ai_attempts.request_id"
                target = "EXISTS (SELECT 1"
                revised = {
                    name: statement.replace(source, target).replace(
                        "WHERE ai_attempts.finished_at", "WHERE ai_attempts.request_id = ai_requests.id AND ai_attempts.finished_at"
                    ) for name, statement in sql.items()
                }
                assert revised["claim_active"] != sql["claim_active"]
                result["cases"]["exists_and_time_indexes"] = benchmark(conn, revised, samples=options.samples)
                probe.rollback()
    if options.upgrade != "0009":
        start = perf_counter_ns()
        command.upgrade(cfg, options.upgrade)
        result["upgradeMs"] = (perf_counter_ns() - start) / 1e6
        command.upgrade(cfg, options.upgrade)
        with engine.begin() as conn:
            result["digestAfter"] = digest(conn)
            assert result["digestBefore"] == result["digestAfter"]
            result["indexesAfter"] = indexes(conn)
            assert result["indexesAfter"] == result["indexesBefore"] | {
                "ix_ai_attempts_finished_at": ["finished_at"],
                "ix_ai_attempts_started_at": ["started_at"],
            }
            result["immutableGuardSqlstate"] = check_ledger_guard(conn)
            result["cases"][options.upgrade] = benchmark(conn, sql, samples=options.samples)
        command.downgrade(cfg, "0009")
        with engine.begin() as conn:
            result["digestAfterRollback"] = digest(conn)
            result["indexesAfterRollback"] = indexes(conn)
            assert result["digestAfterRollback"] == result["digestBefore"]
            assert result["indexesAfterRollback"] == result["indexesBefore"]
            result["immutableGuardAfterRollback"] = check_ledger_guard(conn)
    baseline = result["cases"]["0009"]
    for scenario in result["cases"].values():
        assert {k: v["result"] for k, v in scenario.items()} == {k: v["result"] for k, v in baseline.items()}
    options.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
