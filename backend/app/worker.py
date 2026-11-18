"""Persistent queue worker. A dead dispatch lease is unknown and never retried."""

import json
import logging
import signal
import threading
from pathlib import Path
from uuid import uuid4
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from app.auth import Fault
from app.config import Settings
from app.queue import Queue
from app.gateway_provider import FakeProvider, ProviderFailure, build_request
from app.real_vision_provider import RealVisionProvider

logger = logging.getLogger("qingshi.worker")


class Worker:
    def __init__(self, queue, provider=None, worker_id=None):
        self.queue, self.provider = queue, provider or FakeProvider()
        self.id = worker_id or str(uuid4())

    def run_one(self, hook=None):
        self.queue.check_dispatch()
        if hasattr(self.provider, "preflight"):
            self.provider.preflight()
        claim = self.queue.claim(self.id)
        if not claim:
            return False
        request_id, fence = claim
        if hook:
            hook("claimed")
        work = self.queue.dispatch(request_id, fence, self.id)
        if work is None:
            return False
        if hook:
            hook("dispatch_marked")
        kind, payload = work
        body = build_request(kind, payload)
        stop = threading.Event()

        def heartbeat():
            while not stop.wait(max(1, self.queue.cfg.lease_seconds / 3)):
                try:
                    if not self.queue.heartbeat(request_id, fence, self.id):
                        return
                except (Fault, SQLAlchemyError):
                    logger.warning("heartbeat_unavailable")
                    return

        thread = threading.Thread(target=heartbeat, daemon=True)
        thread.start()
        try:
            if not self.queue.check_dispatch(request_id, fence, self.id):
                return False
            try:
                raw = self.provider.execute(kind, body)
            except ProviderFailure as failure:
                return self.queue.finish(request_id, fence, self.id, failure=failure)
            except Exception:
                return self.queue.finish(
                    request_id, fence, self.id, failure=ProviderFailure("unknown")
                )
            if hook:
                hook("provider_returned")
            return self.queue.finish(request_id, fence, self.id, raw=raw)
        finally:
            stop.set()
            thread.join(timeout=2)


def main():
    cfg = Settings()
    if cfg.auth_mode != "account" or not cfg.database_url.startswith("postgresql"):
        raise RuntimeError("Persistent worker requires account mode and PostgreSQL")
    engine = create_engine(
        cfg.database_url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 3},
    )
    worker = Worker(
        Queue(engine, cfg),
        RealVisionProvider(cfg)
        if cfg.provider == "deepseek"
        else FakeProvider(
            recognition_fixture=json.dumps(
                json.loads(Path(cfg.mock_recognition_fixture_file).read_text()),
                ensure_ascii=False,
            )
            if cfg.mock_recognition_fixture_file
            else None
        ),
    )
    stopped = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stopped.set())
    try:
        while not stopped.is_set():
            try:
                worker.queue.recover_and_clean()
                worker.run_one()
            except Fault:
                pass  # Missing config/emergency switch fails closed, polling resumes.
            except SQLAlchemyError:
                logger.warning("worker_database_unavailable")
            except Exception:
                logger.warning("worker_iteration_failed")
            stopped.wait(0.5)
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
