"""Confirm that the real Worker timer calls the measured renewal entry point."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event, Lock

from sqlalchemy.orm import Session

from app.db import AIRequest
from app.gateway_provider import FakeProvider
from app.worker import run_workers
from lab import Synthetic, database_url
from measure import ConcurrentProbe
from test_auth import ai, login, register_ai


def test_default_workers_renew_in_flight_synthetic_requests(tmp_path):
    app = Synthetic(database_url("p26_timer"), tmp_path)
    queue = app.worker_queue()
    try:
        width = app.config.global_concurrency
        app.config.lease_seconds = 3  # One real timer second per renewal.
        requests = {app.submit()}
        auth = (app.client, None, app.now, app.app)
        for _ in range(width - 1):
            response = ai(app.client, login(auth, register_ai(auth)))
            assert response.status_code == 202, response.text
            requests.add(response.json()["request_id"])

        arrived, release, stopped = Barrier(width + 1, timeout=10), Event(), Event()
        renewed, all_renewed, lock = set(), Event(), Lock()
        advanced = app.now[0] + 1

        class BlockingFake(FakeProvider):
            def execute(self, kind, request):
                arrived.wait()
                if not release.wait(10):
                    raise TimeoutError("synthetic provider was not released")
                return super().execute(kind, request)

        provider = BlockingFake()
        probe = ConcurrentProbe(queue.engine)
        probe.keep = True
        heartbeat = queue.heartbeat

        def observe(request_id, *ownership):
            now = app.now[0]
            alive = probe.call("timer", heartbeat, request_id, *ownership)
            if alive and now == advanced:
                with lock:
                    renewed.add(request_id)
                    if renewed == requests:
                        all_renewed.set()
            return alive

        queue.heartbeat = observe
        with ThreadPoolExecutor(max_workers=1) as pool:
            worker = pool.submit(
                run_workers, queue, provider, stopped, concurrency=width
            )
            try:
                arrived.wait()
                app.now[0] = advanced
                assert all_renewed.wait(8)
                with Session(queue.engine) as db:
                    for rid in requests:
                        row = db.get(AIRequest, rid)
                        assert row.state == "dispatching"
                        assert row.lease_until == advanced + app.config.lease_seconds
            finally:
                stopped.set()
                release.set()
            worker.result(timeout=12)

        samples = probe.samples["timer"]
        assert len(samples) >= width
        for row in samples:
            assert (row["transactions"], row["sql"], len(row["identity_ns"])) == (
                1,
                4,
                1,
            )
        assert provider.calls == width
        with Session(queue.engine) as db:
            assert all(db.get(AIRequest, rid).state == "succeeded" for rid in requests)
        print(
            f"{width} Worker timer threads renewed {len(renewed)} leases; "
            f"{len(samples)} renewal transactions, one identity query each; "
            f"{provider.calls} synthetic sends settled"
        )
    finally:
        queue.engine.dispose()
        app.close()
