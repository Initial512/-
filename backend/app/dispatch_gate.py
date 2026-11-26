"""Bind a DB approval to an independently stored deployment epoch."""

from collections import OrderedDict
from threading import Lock
from time import monotonic
from uuid import UUID

from sqlalchemy import text

from app.auth import Fault
from app.private_files import read_regular_file


class CheckedFileCache:
    """Reuse the parsed value only after verifying the bytes of the opened file."""

    def __init__(self, parse, read_limit, *, private=True):
        self._parse, self._read_limit, self._private = parse, read_limit, private
        self._entries = OrderedDict()
        self._lock = Lock()

    def read(self, path):
        fingerprint, raw = read_regular_file(
            path, self._read_limit, private=self._private
        )
        # Some filesystems give successive writes the same inode timestamps.
        key = (fingerprint, raw)
        with self._lock:
            cached = self._entries.get(path)
            if cached is not None and cached[0] == key:
                self._entries.move_to_end(path)
                return cached[1]
            value = self._parse(raw)
            self._entries[path] = (key, value)
            self._entries.move_to_end(path)
            if len(self._entries) > 16:
                self._entries.popitem(last=False)
            return value


def _parse_epoch(raw):
    value = raw.decode("ascii").removesuffix("\n")
    epoch = UUID(value)
    if str(epoch) != value or epoch.version != 4:
        raise ValueError
    return value


_epoch_cache = CheckedFileCache(_parse_epoch, 64, private=False)


def deployment_epoch(path):
    if not path:
        raise Fault(503, "dispatch_isolated")
    try:
        return _epoch_cache.read(path)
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


def _binding_identity(db, epoch):
    if db.get_bind().dialect.name == "sqlite":
        return "sqlite-test"
    # A new transaction may be routed to another backend by a DB proxy.
    # Never carry a verified identity across that boundary.
    conn = db.connection()
    transaction = conn.get_transaction()
    key = (transaction, epoch)
    cached = db.info.get("dispatch_binding_identity")
    now = monotonic()
    if not conn.invalidated and cached and cached[0] == key and now < cached[1]:
        return cached[2]
    identity = database_identity(db)
    db.info["dispatch_binding_identity"] = (key, now + 1, identity)
    return identity


def require_binding(db, control, path, *, reviewed=True):
    if reviewed and not control.dispatch_reviewed:
        raise Fault(503, "dispatch_isolated")
    epoch = deployment_epoch(path)
    if epoch != control.dispatch_epoch or (
        _binding_identity(db, epoch) != control.dispatch_db_identity
    ):
        raise Fault(503, "dispatch_isolated")
