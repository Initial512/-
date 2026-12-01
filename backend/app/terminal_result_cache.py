"""Bounded process-local cache for successfully opened terminal AI results."""

from collections import OrderedDict
from copy import deepcopy
import hashlib
import json
import threading
import time


class TerminalResultCache:
    def __init__(self, ttl_seconds=5.0, max_entries=128, clock=time.monotonic):
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self.clock = clock
        self._entries = OrderedDict()
        self._lock = threading.Lock()

    def __len__(self):
        with self._lock:
            return len(self._entries)

    def clear(self):
        with self._lock:
            self._entries.clear()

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
            now = self.clock()
            with self._lock:
                entry = self._entries.get(key)
                if entry is not None:
                    expires_at, plaintext = entry
                    if expires_at > now:
                        self._entries.move_to_end(key)
                        return deepcopy(plaintext)
                    del self._entries[key]

        plaintext = vault.open(envelope, request_id + ":result")
        if key is None or plaintext is None:
            return plaintext

        cached = deepcopy(plaintext)
        now = self.clock()
        with self._lock:
            self._entries[key] = (now + self.ttl_seconds, cached)
            self._entries.move_to_end(key)
            expired = [
                cached_key
                for cached_key, (expires_at, _) in self._entries.items()
                if expires_at <= now
            ]
            for cached_key in expired:
                del self._entries[cached_key]
            while len(self._entries) > self.max_entries:
                self._entries.popitem(last=False)
        return plaintext


_CACHE = TerminalResultCache()


def open_terminal_result(vault, request_id, envelope):
    return _CACHE.open(vault, request_id, envelope)
