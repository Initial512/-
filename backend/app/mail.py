"""Replaceable service; no HTTP retrieval endpoint and no outbound transport."""

from typing import Protocol
from threading import Lock


class Mailer(Protocol):
    def send(self, email: str, purpose: str, token: str) -> None: ...


class MockMailer:
    def __init__(self):
        self._messages = []
        self._lock = Lock()

    def send(self, email, purpose, token):
        # Only explicitly injected in-process test doubles retain challenge plaintext.
        pass


class TestMailbox(MockMailer):
    __test__ = False

    def send(self, email, purpose, token):
        with self._lock:
            self._messages.append((email, purpose, token))

    def take(self, email, purpose):
        with self._lock:
            return next(
                t for e, p, t in reversed(self._messages) if e == email and p == purpose
            )


class FileTestMailbox(MockMailer):
    """Opt-in isolated container test artifact; never a public retrieval API."""

    def send(self, email, purpose, token):
        import os
        import json
        from pathlib import Path

        folder = Path("/tmp/qingshi-test-mail")
        folder.mkdir(mode=0o700, exist_ok=True)
        path = folder / (token.split(".")[0] + ".json")
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as out:
            json.dump({"email": email, "purpose": purpose, "token": token}, out)
