"""Wake foreground readers without keeping a database session open."""

import asyncio
from contextlib import contextmanager, suppress
from threading import Event, Lock
from time import monotonic

from starlette.requests import ClientDisconnect

from app.auth import Fault
from app.queue import PENDING_STATES

MAX_WAIT_MS = 5000
RECHECK_SECONDS = 0.5


class RecognitionWait:
    def __init__(self, engine):
        self.engine = engine
        self.lock = Lock()
        self.waiters = {}

    def wake(self, operation_id):
        with self.lock:
            groups = (
                self.waiters.values()
                if operation_id is None
                else (self.waiters.get(operation_id, {}),)
            )
            for group in groups:
                for loop, changed in group.values():
                    with suppress(
                        RuntimeError
                    ):  # The request's event loop may be closing.
                        loop.call_soon_threadsafe(changed.set)

    @contextmanager
    def subscribe(self, operation_id, user_id):
        changed = asyncio.Event()
        waiter = asyncio.get_running_loop(), changed
        with self.lock:
            group = self.waiters.setdefault(operation_id, {})
            if user_id in group:
                raise Fault(409, "operation_wait_in_progress")
            group[user_id] = waiter
        try:
            yield changed
        finally:
            with self.lock:
                del group[user_id]
                if not group:
                    del self.waiters[operation_id]

    async def read(self, request, operation_id, wait_ms, authenticate, lookup):
        loop = asyncio.get_running_loop()
        duration = wait_ms / 1000
        deadline = monotonic() + duration
        # Leave room for the final status read and session check.
        wait_until = deadline - min(0.05, duration / 4)
        stopped = Event()

        async def watch_disconnect():
            while (await request.receive())["type"] != "http.disconnect":
                pass

        disconnect = asyncio.create_task(watch_disconnect())

        async def ready(task, timeout):
            try:
                done, _ = await asyncio.wait(
                    (task, disconnect),
                    timeout=timeout,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                if disconnect in done:
                    raise ClientDisconnect()
                return task in done
            finally:
                if not task.cancel() and not task.cancelled():
                    task.exception()

        def check_deadline():
            if stopped.is_set() or monotonic() >= deadline:
                raise Fault(504, "operation_wait_timeout")

        async def read_db(read):
            if disconnect.done():
                raise ClientDisconnect()
            check_deadline()

            def run():
                check_deadline()
                with self.engine.connect() as connection:
                    # A synchronous checkout may finish after the HTTP request
                    # left. Release it without issuing a stale status read.
                    check_deadline()
                    return read(connection)

            task = loop.run_in_executor(None, run)
            if not await ready(task, max(0, deadline - monotonic())):
                raise Fault(504, "operation_wait_timeout")
            check_deadline()
            return task.result()

        try:
            user_id = await read_db(authenticate)
            with self.subscribe(operation_id, user_id) as changed:
                # Subscribe before reading and clear before each read to close the
                # read/commit/wait race. Each lookup closes its own DB session.
                while True:
                    changed.clear()
                    result = await read_db(
                        lambda connection: lookup(user_id, connection)
                    )
                    remaining = wait_until - monotonic()
                    if result["state"] not in PENDING_STATES or remaining <= 0:
                        # A session can be revoked while the GET is waiting.
                        await read_db(authenticate)
                        return result
                    await ready(
                        loop.create_task(changed.wait()),
                        min(remaining, RECHECK_SECONDS),
                    )
        except ClientDisconnect:
            return None
        finally:
            stopped.set()
            disconnect.cancel()
            with suppress(asyncio.CancelledError):
                await disconnect
