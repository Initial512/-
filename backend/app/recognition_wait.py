"""Wake foreground readers without keeping a database session open."""

import asyncio
from contextlib import contextmanager, suppress
from threading import Lock

from starlette.concurrency import run_in_threadpool

from app.queue import PENDING_STATES

MAX_WAIT_MS = 5000
RECHECK_SECONDS = 0.5


class RecognitionWait:
    def __init__(self):
        self.lock = Lock()
        self.waiters = {}

    def wake(self, operation_id):
        with self.lock:
            groups = (
                self.waiters.values()
                if operation_id is None
                else (self.waiters.get(operation_id, ()),)
            )
            for group in groups:
                for loop, changed in group:
                    with suppress(
                        RuntimeError
                    ):  # The request's event loop may be closing.
                        loop.call_soon_threadsafe(changed.set)

    @contextmanager
    def subscribe(self, operation_id):
        changed = asyncio.Event()
        waiter = asyncio.get_running_loop(), changed
        with self.lock:
            self.waiters.setdefault(operation_id, set()).add(waiter)
        try:
            yield changed
        finally:
            with self.lock:
                group = self.waiters[operation_id]
                group.remove(waiter)
                if not group:
                    del self.waiters[operation_id]

    async def read(self, request, operation_id, wait_ms, lookup):
        deadline = asyncio.get_running_loop().time() + wait_ms / 1000
        with self.subscribe(operation_id) as changed:

            async def watch_disconnect():
                while (await request.receive())["type"] != "http.disconnect":
                    pass
                changed.set()

            disconnect = asyncio.create_task(watch_disconnect())
            try:
                # Subscribe before reading and clear before each read to close the
                # read/commit/wait race. Each lookup closes its own DB session.
                while not disconnect.done():
                    changed.clear()
                    result = await run_in_threadpool(lookup)
                    if disconnect.done():
                        break
                    remaining = deadline - asyncio.get_running_loop().time()
                    if result["state"] not in PENDING_STATES or remaining <= 0:
                        return result
                    with suppress(TimeoutError):
                        await asyncio.wait_for(
                            changed.wait(), min(remaining, RECHECK_SECONDS)
                        )
                return None
            finally:
                disconnect.cancel()
                with suppress(asyncio.CancelledError):
                    await disconnect
