"""Apply the HTTP wait budget to a long recognition GET's database reads."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from contextvars import ContextVar, copy_context
import logging
from math import ceil
import sqlite3
from threading import BoundedSemaphore, Event, Lock
from time import monotonic

import psycopg
from sqlalchemy import event
from sqlalchemy.exc import DBAPIError
from sqlalchemy.pool import QueuePool
from sqlalchemy.pool.base import _ConnectionRecord
from sqlalchemy.util.queue import Empty, Queue

from app.auth import Fault

logger = logging.getLogger("qingshi.recognition_read")
_checkout_budget = ContextVar("recognition_checkout_budget", default=None)
_driver_checkout = ContextVar("recognition_driver_checkout", default=None)
# Bound the number of driver calls that can outlive their HTTP requests.
_CHECKOUT_WORKER_LIMIT = 8
_checkout_workers = ThreadPoolExecutor(
    max_workers=_CHECKOUT_WORKER_LIMIT, thread_name_prefix="recognition-checkout"
)
_checkout_workers_available = BoundedSemaphore(_CHECKOUT_WORKER_LIMIT)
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

    def connect(self):
        budget = _checkout_budget.get()
        if budget is None:
            return super().connect()
        return _DriverCheckout(self, budget).connect(super().connect)

    def _create_connection(self):
        budget = _checkout_budget.get()
        if budget is not None:
            budget.check()
            # Reserve the record before the first DBAPI call, as on reuse.
            return _ConnectionRecord(self, connect=False)
        return super()._create_connection()

    def _do_get(self):
        record = super()._do_get()
        checkout = _driver_checkout.get()
        if checkout is not None:
            try:
                checkout.reserve(record)
            except Fault:
                super()._do_return_conn(record)
                raise
        return record

    def _do_return_conn(self, record):
        checkout = record.record_info.pop(_driver_checkout, None)
        if checkout is not None and not checkout.check_in():
            record.close()
        else:
            super()._do_return_conn(record)

    def _close_connection(self, raw, *, terminate=False):
        checkout = _driver_checkout.get()
        if checkout is not None:
            # A queued cancel and a late close can target the same driver handle.
            with checkout.interrupt_lock:
                checkout.closing = raw
        super()._close_connection(raw, terminate=terminate)

    def _should_wrap_creator(self, creator):
        invoke = super()._should_wrap_creator(creator)

        def create(record):
            budget = _checkout_budget.get()
            if budget is None:
                return invoke(record)
            budget.check()
            raw = invoke(record)
            if budget.expired():
                self._close_connection(raw)
                budget.check()
            return raw

        return create

    def _invalidate(self, connection, exception=None, _checkin=True):
        checkout = _driver_checkout.get()
        if checkout is None:
            return super()._invalidate(connection, exception, _checkin)
        with checkout.lock:
            # A late failed probe has no authority over the replacement slot.
            if not checkout.budget.expired():
                super()._invalidate(connection, exception, _checkin=False)
        if _checkin and getattr(connection, "is_valid", False):
            connection.invalidate(exception)


@event.listens_for(RecognitionQueuePool, "checkout")
def _check_checkout_budget(*_args):
    budget = _checkout_budget.get()
    if budget is not None:
        budget.check()


class _DriverCheckout:
    def __init__(self, pool, budget):
        self.pool = pool
        self.budget = budget
        self.lock = Lock()
        self.interrupt_lock = Lock()
        self.closing = None
        self.record = None
        self.abandoned = False
        self.outcome = None
        self.error = None
        self.ready = Event()
        self.handoff = Event()

    def reserve(self, record):
        with self.lock:
            if self.record is not record:
                self.budget.check()
                self.record = record
                record.record_info[_driver_checkout] = self

    def check_in(self):
        with self.lock:
            self.record = None
            return not self.abandoned

    def connect(self, connect):
        while not _checkout_workers_available.acquire(
            timeout=min(0.02, self.budget.remaining())
        ):
            self.budget.check()
        try:
            _checkout_workers.submit(copy_context().run, self.run, connect)
        except BaseException:
            _checkout_workers_available.release()
            raise
        try:
            while not self.ready.wait(min(0.02, self.budget.remaining())):
                self.budget.check()
            self.budget.check()
            if self.error is not None:
                raise self.error
            return self.outcome
        except BaseException:
            self.abandon()
            raise
        finally:
            self.handoff.set()

    def run(self, connect):
        token = _driver_checkout.set(self)
        try:
            try:
                self.budget.check()
                self.outcome = connect()
            except BaseException as error:
                self.error = error
            self.ready.set()
            self.handoff.wait()
            if self.abandoned and self.outcome is not None:
                self.outcome.invalidate()
        finally:
            _driver_checkout.reset(token)
            _checkout_workers_available.release()

    def abandon(self):
        with self.lock:
            self.abandoned = True
            record = self.record
            raw = record.dbapi_connection if record is not None else None
        if record is not None:
            # Give ordinary waiters an empty slot now. Only the driver thread
            # may return (and close) the retired record when its I/O ends.
            self.pool._do_return_conn(_ConnectionRecord(self.pool, connect=False))
        if raw is not None:
            _cancellations.submit(self.interrupt, raw)

    def interrupt(self, raw):
        with self.interrupt_lock:
            if self.closing is not raw:
                _interrupt(raw)


def _interrupt(raw):
    try:
        if isinstance(raw, psycopg.Connection):
            raw.cancel_safe(timeout=0.25)
        elif isinstance(raw, sqlite3.Connection):
            raw.interrupt()
    except (psycopg.Error, sqlite3.Error):
        logger.warning("operation_read_cancel_failed")


class RecognitionRead:
    def __init__(self, deadline):
        self.deadline = deadline
        self.stopped = Event()
        self._lock = Lock()
        self._active = None

    def remaining(self):
        return self.deadline - monotonic()

    def expired(self):
        return self.stopped.is_set() or self.remaining() <= 0

    def check(self, *_args):
        if self.expired():
            raise Fault(504, "operation_wait_timeout")

    def cancel(self):
        self.stopped.set()
        if self._active is not None:
            _cancellations.submit(self._interrupt)

    def _interrupt(self):
        # Keep the driver's cancel request scoped to this checkout. The read
        # cannot return its connection to the pool while this lock is held.
        with self._lock:
            _interrupt(self._active)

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
