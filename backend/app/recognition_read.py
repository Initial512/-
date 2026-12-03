"""Apply the HTTP wait budget to a long recognition GET's database reads."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from contextvars import ContextVar
import logging
from math import ceil
import sqlite3
from threading import Event, Lock
from time import monotonic

import psycopg
from sqlalchemy import event
from sqlalchemy.exc import DBAPIError
from sqlalchemy.pool import QueuePool
from sqlalchemy.util.queue import Empty, Queue

from app.auth import Fault

logger = logging.getLogger("qingshi.recognition_read")
_checkout_budget = ContextVar("recognition_checkout_budget", default=None)
_cancellations = ThreadPoolExecutor(
    max_workers=4, thread_name_prefix="recognition-cancel"
)


class _DeadlineQueue(Queue):
    def get(self, block=True, timeout=None):
        budget = _checkout_budget.get()
        if budget is None or not block:
            return super().get(block, timeout)
        while True:
            budget.check()
            try:
                # Keep recognition reads out of the ordinary pool waiter queue.
                # A cancelled read must not consume a check-in or its wakeup.
                return super().get(block=False)
            except Empty:
                budget.stopped.wait(min(0.02, budget.remaining()))

    def _get(self):
        # Check again under the queue mutex before removing a returned connection.
        budget = _checkout_budget.get()
        if budget is not None:
            budget.check()
        return super()._get()


class RecognitionQueuePool(QueuePool):
    _queue_class = _DeadlineQueue

    def _create_connection(self):
        budget = _checkout_budget.get()
        if budget is not None:
            budget.check()
        return super()._create_connection()


class RecognitionRead:
    def __init__(self, deadline):
        self.deadline = deadline
        self.stopped = Event()
        self._lock = Lock()
        self._active = None

    def remaining(self):
        return self.deadline - monotonic()

    def check(self, *_args):
        if self.stopped.is_set() or self.remaining() <= 0:
            raise Fault(504, "operation_wait_timeout")

    def cancel(self):
        self.stopped.set()
        if self._active is not None:
            _cancellations.submit(self._interrupt)

    def _interrupt(self):
        # Keep the driver's cancel request scoped to this checkout. The read
        # cannot return its connection to the pool while this lock is held.
        with self._lock:
            raw = self._active
            try:
                if isinstance(raw, psycopg.Connection):
                    raw.cancel_safe(timeout=0.25)
                elif isinstance(raw, sqlite3.Connection):
                    raw.interrupt()
            except (psycopg.Error, sqlite3.Error):
                logger.warning("operation_read_cancel_failed")

    def run(self, engine, read):
        token = _checkout_budget.set(self)
        try:
            self.check()
            with engine.connect() as connection, ExitStack() as restore:
                raw = connection.connection.driver_connection
                with self._lock:
                    self.check()
                    self._active = raw
                try:
                    event.listen(connection, "before_cursor_execute", self.check)
                    restore.callback(
                        event.remove, connection, "before_cursor_execute", self.check
                    )
                    self._limit_sql(connection, raw, restore)
                    return read(connection)
                finally:
                    with self._lock:
                        self._active = None
        except (
            DBAPIError,
            psycopg.errors.QueryCanceled,
            sqlite3.OperationalError,
        ) as error:
            driver_error = getattr(error, "orig", error)
            if isinstance(driver_error, psycopg.errors.QueryCanceled) or (
                isinstance(driver_error, sqlite3.OperationalError)
                and getattr(driver_error, "sqlite_errorcode", 0) & 0xFF
                in {
                    sqlite3.SQLITE_INTERRUPT,
                    sqlite3.SQLITE_BUSY,
                    sqlite3.SQLITE_LOCKED,
                }
            ):
                raise Fault(504, "operation_wait_timeout") from None
            raise
        finally:
            _checkout_budget.reset(token)

    def _limit_sql(self, connection, raw, restore):
        self.check()
        remaining_ms = max(1, ceil(self.remaining() * 1000))
        if isinstance(raw, psycopg.Connection):
            # The setting is transaction-local. Preserve a stricter site limit.
            connection.exec_driver_sql(
                "SELECT set_config('statement_timeout', "
                "LEAST(%s, COALESCE(NULLIF(setting::int, 0), %s))::text, true) "
                "FROM pg_settings WHERE name = 'statement_timeout'",
                (remaining_ms, remaining_ms),
            ).close()
        elif isinstance(raw, sqlite3.Connection):
            previous = raw.execute("PRAGMA busy_timeout").fetchone()[0]
            # SQLite's progress handler is dormant while waiting on a file lock.
            raw.execute(
                f"PRAGMA busy_timeout = {min(previous, remaining_ms, 50)}"
            ).close()
            restore.callback(
                lambda: raw.execute(f"PRAGMA busy_timeout = {previous}").close()
            )
            raw.set_progress_handler(
                lambda: self.stopped.is_set() or self.remaining() <= 0, 1000
            )
            restore.callback(raw.set_progress_handler, None, 0)
