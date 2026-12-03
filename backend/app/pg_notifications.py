"""Transactional wake signals over a dedicated PostgreSQL session."""

from contextlib import contextmanager
import logging
from threading import Event, Thread

import psycopg
from psycopg import sql
from sqlalchemy import text

logger = logging.getLogger("qingshi.notifications")

RECOGNITION_DONE = "qingshi_recognition_done"
QUEUE_READY = "qingshi_queue_ready"


def notify(db, channel, payload=""):
    if db.get_bind().dialect.name == "postgresql":
        # PostgreSQL delivers only after commit and drops the signal on rollback.
        db.execute(
            text("SELECT pg_notify(:channel, :payload)"),
            {
                "channel": channel,
                "payload": payload,
            },
        )


@contextmanager
def listen(engine, channel, wake):
    if engine.dialect.name != "postgresql":
        yield
        return

    stopped = Event()
    args, options = engine.dialect.create_connect_args(engine.url)

    def receive():
        while not stopped.is_set():
            try:
                with psycopg.connect(
                    *args,
                    **(
                        options
                        | {
                            "autocommit": True,
                            "connect_timeout": 3,
                            "application_name": channel,
                        }
                    ),
                ) as conn:
                    conn.execute(sql.SQL("LISTEN {}").format(sql.Identifier(channel)))
                    # Register first, then recheck work that may have appeared offline.
                    wake(None)
                    while not stopped.is_set():
                        for message in conn.notifies(timeout=0.5, stop_after=1):
                            wake(message.payload)
            except psycopg.Error:
                if not stopped.is_set():
                    logger.warning(
                        "notification_listener_unavailable channel=%s", channel
                    )
                    stopped.wait(0.5)

    thread = Thread(target=receive, name=channel, daemon=True)
    thread.start()
    try:
        yield
    finally:
        stopped.set()
        thread.join(timeout=4)
