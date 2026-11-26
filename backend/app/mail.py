"""Replaceable service; no HTTP retrieval endpoint and no outbound transport."""

from threading import Lock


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
        import stat

        dir_fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            info = os.fstat(dir_fd)
            if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) & 0o077:
                raise ValueError("test mailbox directory is not private")
            name = token.split(".", 1)[0] + ".json"
            fd = os.open(
                name,
                os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                0o600,
                dir_fd=dir_fd,
            )
            with os.fdopen(fd, "w") as out:
                json.dump({"email": email, "purpose": purpose, "token": token}, out)
        finally:
            os.close(dir_fd)
