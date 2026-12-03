"""Best-effort PostgreSQL wake signals and a dedicated listener."""

from contextlib import contextmanager
import logging
from queue import Full, Queue
from threading import Event, Lock, Thread

import psycopg
from psycopg import sql

logger = logging.getLogger("qingshi.notifications")

RECOGNITION_DONE = "qingshi_recognition_done"
QUEUE_READY = "qingshi_queue_ready"

_pending = Queue(maxsize=128)
_sender_lock = Lock()
_sender = None


def notify(engine, channel, payload=""):
    """Queue a wake signal after the caller has committed its transaction."""
    if engine.dialect.name != "postgresql":
        return
    global _sender
    try:
        if _sender is None:
            with _sender_lock:
                if _sender is None:
                    thread = Thread(target=_send_pending, name="pg-notify", daemon=True)
                    thread.start()
                    _sender = thread
        _pending.put_nowait((engine, channel, payload))
    except (Full, RuntimeError):
        # The Worker and operation waiters also check their state periodically.
        logger.warning("notification_dropped channel=%s", channel)


def _send_pending():
    while True:
        engine, channel, payload = _pending.get()
        try:
            args, options = engine.dialect.create_connect_args(engine.url)
            settings = options.get("options") or ""
            # Keep notification traffic off the business connection pool.
            with psycopg.connect(
                *args,
                **(
                    options
                    | {
                        "autocommit": True,
                        "connect_timeout": 3,
                        "application_name": "qingshi_notification_sender",
                        "options": f"{settings} -c statement_timeout=500ms",
                    }
                ),
            ) as conn:
                conn.execute("SELECT pg_notify(%s, %s)", (channel, payload))
        except psycopg.Error:
            logger.warning("notification_send_failed channel=%s", channel)
        finally:
            _pending.task_done()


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
