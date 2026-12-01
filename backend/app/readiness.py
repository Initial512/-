import time
from threading import Event, Lock

from sqlalchemy import text

from app.auth import Fault

REVISION = "0021"
# Successful table/column checks are reused for this many seconds per process.
SCHEMA_TTL_SECONDS = 15.0

PRODUCTION_SCHEMA = (
    "SELECT photo_receipt FROM health_sync_consents LIMIT 0",
    "SELECT created_at_ms FROM ai_requests LIMIT 0",
    "SELECT upload_id,content_kid,generation,meal_revision FROM meal_photo_backups LIMIT 0",
    "SELECT image FROM ai_payloads LIMIT 0",
    *(
        f"SELECT 1 FROM {table} LIMIT 0"
        for table in (
            "auth_sessions",
            "health_sync_heads",
            "health_records",
            "health_record_versions",
            "health_sync_snapshot_items",
            "meal_photo_backups",
            "meal_photo_chunks",
            "photo_quotas",
            "ai_control",
            "ai_reservations",
            "budget_accounts",
        )
    ),
)
CORE_SCHEMA = (
    "SELECT id FROM ai_requests LIMIT 0",
    "SELECT id FROM users LIMIT 0",
    "SELECT request_id FROM ai_attempts LIMIT 0",
)


class _Refresh:
    def __init__(self, epoch, previous=None):
        self.epoch = epoch
        # The refresh in flight when this one started. This one runs only after
        # it and its own unfinished predecessors end. Cleared once waited for.
        self.previous = previous
        self.done = Event()
        self.ok = False


class Readiness:
    """Readiness probe that checks the database, vault and revision every time.

    The full table/column check runs on a cold start or after the TTL, and only
    a successful result is kept, after the leader's connection has closed
    cleanly. One thread refreshes while the others wait. Any failed probe drops
    the cached result, and a refresh started before that failure is not kept;
    the next refresh waits for it to end, so schema checks never overlap. That
    wait holds no pooled connection.
    """

    def __init__(self, engine, cfg, health_sync, clock=None):
        self.engine = engine
        self.cfg = cfg
        self.health_sync = health_sync
        self.clock = clock or time.monotonic
        self.lock = Lock()
        self.epoch = 0
        self.fresh_until = {}
        self.refreshing = {}

    def check(self):
        production = self.cfg.environment == "production"
        refresh, leader = None, False
        try:
            with self.engine.connect() as conn:
                if production:
                    self.health_sync.require_vault()
                    revisions = (
                        conn.execute(text("SELECT version_num FROM alembic_version"))
                        .scalars()
                        .all()
                    )
                    if revisions != [REVISION]:
                        raise Fault(503, "schema_not_ready")
                else:
                    conn.execute(text("SELECT 1"))
                refresh, leader = self._join(production)
                if leader and refresh.previous is None:
                    self._schema(conn, production)
            if leader and refresh.previous is not None:
                # One round of schema checks at a time per process. Wait for
                # every earlier round without holding a connection: a round that
                # failed before waiting still points at the one it would have
                # waited for. Then borrow a connection.
                earlier = refresh.previous
                while earlier is not None:
                    earlier.done.wait()
                    earlier = earlier.previous
                refresh.previous = None
                with self.engine.connect() as conn:
                    self._schema(conn, production)
            # Publish only after the connection context has exited without error.
            if leader:
                self._finish(refresh, production, ok=True)
            elif refresh is not None:
                refresh.done.wait()
                if not refresh.ok:
                    raise Fault(503, "server")
        except BaseException:
            with self.lock:
                self.epoch += 1
                self.fresh_until.clear()
            if leader:
                self._finish(refresh, production, ok=False)
            raise

    def _schema(self, conn, production):
        for statement in (*(PRODUCTION_SCHEMA if production else ()), *CORE_SCHEMA):
            conn.execute(text(statement))

    def _join(self, production):
        with self.lock:
            if self.fresh_until.get(production, float("-inf")) > self.clock():
                return None, False
            refresh = self.refreshing.get(production)
            if refresh is None or refresh.epoch != self.epoch:
                refresh = self.refreshing[production] = _Refresh(self.epoch, refresh)
                return refresh, True
            return refresh, False

    def _finish(self, refresh, production, ok):
        with self.lock:
            if ok and refresh.epoch == self.epoch:
                self.fresh_until[production] = self.clock() + SCHEMA_TTL_SECONDS
            if self.refreshing.get(production) is refresh:
                # A round that failed before waiting still has predecessors.
                # Skip the ones that ended and hand the slot to the nearest one
                # still running (later refreshes wait for it and its own
                # predecessors); drop the slot only once the whole chain ended.
                earlier = refresh.previous
                while earlier is not None and earlier.done.is_set():
                    earlier = earlier.previous
                if earlier is not None:
                    self.refreshing[production] = earlier
                else:
                    del self.refreshing[production]
        refresh.ok = ok
        refresh.done.set()
