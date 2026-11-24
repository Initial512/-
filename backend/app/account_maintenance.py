"""Periodic account retention, independent of the AI dispatch worker."""

import logging
import signal
import threading
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from app.auth import Auth
from app.config import Settings
from app.mail import MockMailer

logger = logging.getLogger("qingshi.account_maintenance")
POLL_INTERVAL_SECONDS = 3600
BATCH_SIZE = 100


def run_pending(auth, *, limit=BATCH_SIZE):
    batches = 0
    while auth.purge(limit=limit):
        batches += 1
    return batches


def run_maintenance(auth, stopped):
    while not stopped.is_set():
        try:
            run_pending(auth)
        except SQLAlchemyError:
            logger.warning("account_maintenance_database_unavailable")
        stopped.wait(POLL_INTERVAL_SECONDS)


def main():
    cfg = Settings()
    if cfg.auth_mode != "account" or not cfg.database_url.startswith("postgresql"):
        raise RuntimeError("Account maintenance requires account mode and PostgreSQL")
    engine = create_engine(
        cfg.database_url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 3},
    )
    stopped = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stopped.set())
    try:
        run_maintenance(Auth(engine, cfg, MockMailer()), stopped)
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
