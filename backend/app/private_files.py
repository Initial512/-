"""Read small sensitive files through the opened descriptor."""

import os
import stat


def _fingerprint(info):
    return (
        info.st_dev,
        info.st_ino,
        info.st_size,
        info.st_mode,
        info.st_uid,
        info.st_mtime_ns,
        info.st_ctime_ns,
    )


def read_regular_file(path, max_bytes, *, private=True):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as file:
        before = os.fstat(file.fileno())
        if (
            not stat.S_ISREG(before.st_mode)
            or not 0 < before.st_size <= max_bytes
            or before.st_mode & 0o022
            or (private and (before.st_uid != os.geteuid() or before.st_mode & 0o077))
        ):
            raise ValueError("invalid local file")
        raw = file.read(max_bytes + 1)
        after = os.fstat(file.fileno())

        identity = _fingerprint(before)
        if len(raw) != before.st_size or _fingerprint(after) != identity:
            raise ValueError("local file changed while reading")
        return identity, raw
