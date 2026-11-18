"""A scoped approval and one durable paid attempt per deployment epoch."""

import json
import os
import stat
from uuid import UUID

from app.auth import Fault
from app.dispatch_gate import deployment_epoch

RESERVE_NANOYUAN = 2_200_000_000


def approval(cfg, now):
    """The operator publishes an owner-only file outside database backups."""
    try:
        fd = os.open(
            cfg.real_ai_approval_file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        )
        with os.fdopen(fd, "rb") as file:
            info = os.fstat(file.fileno())
            if (
                not stat.S_ISREG(info.st_mode)
                or info.st_mode & 0o077
                or info.st_uid != os.geteuid()
            ):
                raise ValueError
            value = json.loads(file.read(4096))
        epoch = deployment_epoch(cfg.dispatch_marker_file)
        user = str(UUID(value["user_id"]))
        kind = value.get("kind", "recognition")
        if (
            value["epoch"] != epoch
            or value["currency"] != "CNY"
            or value["model"] != "deepseek-flash"
            or value["max_posts"] != 1
            or kind not in ("recognition", "recipe")
            or value["reserve_nanos"] != RESERVE_NANOYUAN
            or value["accept_unproven_cost_bound"] is not True
            or type(value["expires_at"]) is not int
            or not now < value["expires_at"] <= now + 3600
        ):
            raise ValueError
        return epoch, user, kind
    except (OSError, ValueError, TypeError, KeyError):
        raise Fault(503, "real_vision_not_approved") from None


def available(cfg, now, *, consume=False):
    epoch, user, kind = approval(cfg, now)
    try:
        directory = os.open(
            cfg.real_ai_state_dir, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        )
        try:
            info = os.fstat(directory)
            if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
                raise ValueError
            name = epoch + ".used"
            if consume:
                fd = os.open(
                    name,
                    os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                    0o600,
                    dir_fd=directory,
                )
                with os.fdopen(fd, "wb") as file:
                    file.write(b"reserved\n")
                    file.flush()
                    os.fsync(file.fileno())
                os.fsync(directory)
            else:
                try:
                    os.stat(name, dir_fd=directory, follow_symlinks=False)
                except FileNotFoundError:
                    return epoch, user, kind
                raise FileExistsError
        finally:
            os.close(directory)
    except (OSError, ValueError, TypeError):
        raise Fault(503, "real_vision_slot_unavailable") from None
    return epoch, user, kind
