import time
from threading import Event, Lock

from sqlalchemy import text

from app.auth import Fault

REVISION = "0020"
# Successful table/column checks are reused for this many seconds per process.
SCHEMA_TTL_SECONDS = 15.0

PRODUCTION_SCHEMA = (
    "SELECT photo_receipt FROM health_sync_consents LIMIT 0",
    "SELECT created_at_ms FROM ai_requests LIMIT 0",
    "SELECT upload_id,content_kid,generation,meal_revision FROM meal_photo_backups LIMIT 0",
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
    def __init__(self):
        self.done = Event()
        self.ok = False


class Readiness:
    """Readiness probe that checks the database, vault and revision every time.

    The full table/column check runs on a cold start or after the TTL, and only
    a successful result is kept. One thread refreshes while the others wait.
    Any failed probe drops the cached result.
    """

    def __init__(self, engine, cfg, health_sync, clock=None):
        self.engine = engine
        self.cfg = cfg
        self.health_sync = health_sync
        self.clock = clock or time.monotonic
        self.lock = Lock()
        self.fresh_until = {}
        self.refreshing = {}

    def check(self):
        production = self.cfg.environment == "production"
        try:
            if production:
                self.health_sync.require_vault()
            with self.engine.connect() as conn:
                if production:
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
                if leader:
                    self._run(refresh, conn, production)
            if refresh is not None and not leader:
                refresh.done.wait()
                if not refresh.ok:
                    raise Fault(503, "server")
        except BaseException:
            with self.lock:
                self.fresh_until.clear()
            raise

    def _join(self, production):
        with self.lock:
            if self.fresh_until.get(production, float("-inf")) > self.clock():
                return None, False
            refresh = self.refreshing.get(production)
            if refresh is None:
                refresh = self.refreshing[production] = _Refresh()
                return refresh, True
            return refresh, False

    def _run(self, refresh, conn, production):
        try:
            for statement in (*(PRODUCTION_SCHEMA if production else ()), *CORE_SCHEMA):
                conn.execute(text(statement))
            refresh.ok = True
        finally:
            with self.lock:
                if refresh.ok:
                    self.fresh_until[production] = self.clock() + SCHEMA_TTL_SECONDS
                del self.refreshing[production]
            refresh.done.set()
