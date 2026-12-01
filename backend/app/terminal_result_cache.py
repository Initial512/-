"""Bounded process-local cache for successfully opened terminal AI results."""

from collections import OrderedDict
from copy import deepcopy
import hashlib
import json
import threading
import time


class TerminalResultCache:
    def __init__(
        self,
        ttl_seconds=5.0,
        max_entries=128,
        clock=time.monotonic,
        timer_factory=threading.Timer,
    ):
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self.clock = clock
        self._timer_factory = timer_factory
        self._entries = OrderedDict()
        self._lock = threading.Lock()

    def __len__(self):
        with self._lock:
            return len(self._entries)

    def clear(self):
        with self._lock:
            entries = list(self._entries.values())
            self._entries.clear()
            for _expires_at, _plaintext, timer in entries:
                timer.cancel()

    def _expire(self, key, expires_at):
        with self._lock:
            entry = self._entries.get(key)
            if entry is not None and entry[0] == expires_at:
                del self._entries[key]

    @staticmethod
    def _key(vault, request_id, envelope):
        if vault.key is None:
            return None
        try:
            canonical = json.dumps(
                envelope,
                ensure_ascii=False,
                sort_keys=True,
                separators=(",", ":"),
                allow_nan=False,
            ).encode()
        except (TypeError, ValueError):
            return None
        return (
            request_id,
            hashlib.sha256(vault.key).digest(),
            hashlib.sha256(canonical).digest(),
        )

    def open(self, vault, request_id, envelope):
        key = self._key(vault, request_id, envelope)
        if key is not None:
            with self._lock:
                now = self.clock()
                entry = self._entries.get(key)
                if entry is not None:
                    expires_at, plaintext, timer = entry
                    if expires_at > now:
                        self._entries.move_to_end(key)
                        return deepcopy(plaintext)
                    del self._entries[key]
                    timer.cancel()

        plaintext = vault.open(envelope, request_id + ":result")
        if key is None or plaintext is None:
            return plaintext

        cached = deepcopy(plaintext)
        with self._lock:
            now = self.clock()
            previous = self._entries.pop(key, None)
            if previous is not None:
                previous[2].cancel()
            expires_at = now + self.ttl_seconds
            timer = self._timer_factory(
                self.ttl_seconds, self._expire, args=(key, expires_at)
            )
            timer.daemon = True
            entry = (expires_at, cached, timer)
            self._entries[key] = entry
            self._entries.move_to_end(key)
            expired = [
                cached_key
                for cached_key, (cached_expiry, _, _) in self._entries.items()
                if cached_expiry <= now
            ]
            for cached_key in expired:
                removed = self._entries.pop(cached_key)
                removed[2].cancel()
            while len(self._entries) > self.max_entries:
                _, removed = self._entries.popitem(last=False)
                removed[2].cancel()
            if self._entries.get(key) is entry:
                try:
                    timer.start()
                except RuntimeError:
                    del self._entries[key]
                    timer.cancel()
        return plaintext


_CACHE = TerminalResultCache()


def open_terminal_result(vault, request_id, envelope):
    return _CACHE.open(vault, request_id, envelope)
