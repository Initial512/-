"""Best-effort PostgreSQL wake signals and a dedicated listener."""

from contextlib import contextmanager
import logging
from threading import Event, Thread

import psycopg
from psycopg import sql
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

logger = logging.getLogger("qingshi.notifications")

RECOGNITION_DONE = "qingshi_recognition_done"
QUEUE_READY = "qingshi_queue_ready"


def notify(engine, channel, payload=""):
    if engine.dialect.name != "postgresql":
        return
    try:
        # Callers have already committed the business transaction. A separate
        # transaction keeps a failed signal from undoing durable work.
        with engine.begin() as db:
            db.execute(
                text("SELECT pg_notify(:channel, :payload)"),
                {"channel": channel, "payload": payload},
            )
    except SQLAlchemyError:
        logger.warning("notification_send_failed channel=%s", channel)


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
