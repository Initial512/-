"""Persistent queue worker. A dead dispatch lease is unknown and never retried."""

import json
import logging
import signal
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from time import monotonic_ns
from uuid import uuid4
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from app.auth import Fault
from app.config import Settings
from app.observability import configure_logging, log_recognition_timing
from app.pg_notifications import QUEUE_READY, listen
from app.queue import Queue
from app.deepseek_provider import ProviderDisabled
from app.gateway_provider import FakeProvider, ProviderFailure, build_request
from app.real_vision_provider import RealVisionProvider

logger = logging.getLogger("qingshi.worker")

POLL_INTERVAL_SECONDS = 0.5
CLEANUP_INTERVAL_SECONDS = 30
MAINTENANCE_BATCH_SIZE = 100


class Worker:
    def __init__(self, queue, provider=None, worker_id=None):
        self.queue, self.provider = queue, provider or FakeProvider()
        self.id = worker_id or str(uuid4())

    def run_one(self, hook=None, stopped=None):
        self.queue.check_dispatch()
        if hasattr(self.provider, "preflight"):
            self.provider.preflight()
        if stopped and stopped.is_set():
            return False
        claim = self.queue.claim(
            self.id, should_stop=stopped.is_set if stopped else None
        )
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
        try:
            body = build_request(kind, payload)
        except (KeyError, TypeError, ValueError):
            logger.warning("worker_invalid_payload")
            return self.queue.abort_unsent(request_id, fence, self.id)
        stop = threading.Event()

        def heartbeat():
            while not stop.wait(max(1, self.queue.cfg.lease_seconds / 3)):
                try:
                    if not self.queue.heartbeat(request_id, fence, self.id):
                        return
                except Fault:
                    return
                except SQLAlchemyError:
                    logger.warning("heartbeat_unavailable")
                    # The next heartbeat still owns the same fence if the lease is live.
                    continue

        thread = threading.Thread(target=heartbeat, daemon=True)
        thread.start()
        try:
            try:
                dispatched = self.queue.check_dispatch(request_id, fence, self.id)
            except Fault:
                self.queue.abort_unsent(request_id, fence, self.id)
                raise
            if not dispatched:
                return self.queue.abort_unsent(request_id, fence, self.id)
            prompt_evidence = {}
            if kind == "recognition":
                system = body["messages"][0]["content"]
                prompt_evidence["food_system_sha256"] = sha256(
                    system.encode("utf-8")
                ).hexdigest()
            raw, failure = None, None
            provider_disabled = False
            provider_started = monotonic_ns()
            try:
                raw = self.provider.execute(kind, body)
            except ProviderDisabled:
                provider_disabled = True
            except ProviderFailure as error:
                failure = error
            except Exception:
                failure = ProviderFailure("unknown")
            provider_returned = monotonic_ns()
            provider_latency_ms = (provider_returned - provider_started) // 1_000_000
            if kind == "recognition":
                log_recognition_timing(
                    logger,
                    "provider",
                    request_id,
                    fence=fence,
                    started_ns=provider_started,
                    returned_ns=provider_returned,
                    missing_reason="provider_disabled" if provider_disabled else None,
                )
            if provider_disabled:
                return self.queue.abort_unsent(request_id, fence, self.id)
            if hook and failure is None:
                hook("provider_returned")
            for attempt in range(3):
                try:
                    outcome = {}
                    settled = self.queue.finish(
                        request_id,
                        fence,
                        self.id,
                        raw=raw,
                        failure=failure,
                        provider_latency_ms=provider_latency_ms,
                        outcome=outcome,
                    )
                    final_state = outcome.get("state") if settled else None
                    logger.info(
                        json.dumps(
                            {
                                "event": "worker_finished",
                                "request_id": request_id,
                                "kind": kind,
                                **prompt_evidence,
                                "provider_latency_ms": provider_latency_ms,
                                "provider_failed": failure is not None,
                                "provider_error": failure.code
                                if failure is not None
                                else None,
                                "settled": bool(settled),
                                "final_state": final_state,
                                "error_code": outcome.get("error_code")
                                if settled
                                else "lease_lost",
                                "succeeded": bool(settled)
                                and final_state == "succeeded",
                            }
                        )
                    )
                    return settled
                except SQLAlchemyError:
                    if attempt == 2:
                        raise
                    logger.warning("worker_settlement_retry")
                    time.sleep(0.1 * (attempt + 1))
        finally:
            stop.set()
            thread.join(timeout=2)


def run_worker(worker, stopped, *, monotonic=time.monotonic, wake=None):
    next_cleanup = monotonic()
    while not stopped.is_set():
        if wake is not None:
            # Clear before probing so a commit between probe and wait is kept.
            wake.clear()
        worked = False
        try:
            ready, expired_leases = worker.queue.work_flags()
            if expired_leases:
                requeued, blocked = worker.queue.recover_leases(
                    limit=MAINTENANCE_BATCH_SIZE
                )
                ready = (ready or requeued) and not blocked
            if ready and not stopped.is_set():
                worked = worker.run_one(stopped=stopped)
        except Fault:
            pass  # Missing config/emergency switch fails closed, polling resumes.
        except SQLAlchemyError:
            logger.warning("worker_database_unavailable")
        except Exception:
            logger.warning("worker_iteration_failed")
        now = monotonic()
        if now >= next_cleanup and not stopped.is_set():
            next_cleanup = now + CLEANUP_INTERVAL_SECONDS
            try:
                if worker.queue.recover_and_clean(limit=MAINTENANCE_BATCH_SIZE):
                    next_cleanup = now  # Drain a full batch on the next tick.
            except Fault:
                pass
            except SQLAlchemyError:
                logger.warning("worker_cleanup_database_unavailable")
            except Exception:
                logger.warning("worker_cleanup_failed")
        if not worked and not stopped.is_set():
            (wake if wake is not None else stopped).wait(POLL_INTERVAL_SECONDS)


def run_workers(queue, provider, stopped, *, concurrency, monotonic=time.monotonic):
    workers = [Worker(queue, provider) for _ in range(concurrency)]
    wakes = (
        [threading.Event() for _ in workers]
        if queue.engine.dialect.name == "postgresql"
        else [None] * concurrency
    )

    def wake_workers(_payload):
        for wake in wakes:
            wake.set()

    with (
        listen(queue.engine, QUEUE_READY, wake_workers),
        ThreadPoolExecutor(max_workers=concurrency) as pool,
    ):
        futures = [
            pool.submit(run_worker, worker, stopped, monotonic=monotonic, wake=wake)
            for worker, wake in zip(workers, wakes)
        ]
        for future in futures:
            future.result()


def main():
    configure_logging()
    cfg = Settings()
    if cfg.auth_mode != "account" or not cfg.database_url.startswith("postgresql"):
        raise RuntimeError("Persistent worker requires account mode and PostgreSQL")
    engine = create_engine(
        cfg.database_url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 3},
    )
    queue = Queue(engine, cfg)
    provider = (
        RealVisionProvider(cfg)
        if cfg.provider == "deepseek"
        else FakeProvider(
            recognition_fixture=json.dumps(
                json.loads(Path(cfg.mock_recognition_fixture_file).read_text()),
                ensure_ascii=False,
            )
            if cfg.mock_recognition_fixture_file
            else None
        )
    )
    stopped = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stopped.set())
    try:
        run_workers(queue, provider, stopped, concurrency=cfg.global_concurrency)
    finally:
        try:
            if isinstance(provider, RealVisionProvider):
                provider.close()
        finally:
            engine.dispose()


if __name__ == "__main__":
    main()
