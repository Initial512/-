"""Bind a DB approval to an independently stored deployment epoch."""

import os
import stat
from uuid import UUID

from sqlalchemy import text

from app.auth import Fault


def deployment_epoch(path):
    if not path:
        raise Fault(503, "dispatch_isolated")
    try:
        # Refuse symlinks, directories and FIFOs. Read anew through the mounted
        # directory so host-side atomic replacement invalidates running workers.
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as marker:
            if not stat.S_ISREG(os.fstat(marker.fileno()).st_mode):
                raise ValueError
            value = marker.read(64).decode("ascii").removesuffix("\n")
            epoch = UUID(value)
            if str(epoch) != value or epoch.version != 4:
                raise ValueError
            return value
    except (OSError, ValueError):
        raise Fault(503, "dispatch_isolated") from None


def database_identity(db):
    if db.get_bind().dialect.name == "sqlite":
        return "sqlite-test"
    return db.execute(
        text(
            "SELECT c.system_identifier::text || ':' || d.oid::text "
            "FROM pg_catalog.pg_control_system() AS c "
            "JOIN pg_catalog.pg_database AS d ON d.datname = pg_catalog.current_database()"
        )
    ).scalar_one()


def require_binding(db, control, path, *, reviewed=True):
    if (
        (reviewed and not control.dispatch_reviewed)
        or deployment_epoch(path) != control.dispatch_epoch
        or database_identity(db) != control.dispatch_db_identity
    ):
        raise Fault(503, "dispatch_isolated")
