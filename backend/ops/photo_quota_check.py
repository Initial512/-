"""Fail if 0019 photo quota counters differ from the active photo rows."""

from sqlalchemy import create_engine

from app.config import Settings


def main():
    engine = create_engine(Settings().database_url)
    try:
        with engine.connect() as db:
            expected = set(
                db.exec_driver_sql(
                    """
                    SELECT 'user', user_id, COUNT(*), SUM(byte_size),
                           SUM(byte_size - received)
                    FROM meal_photo_backups WHERE deleted = false GROUP BY user_id
                    UNION ALL
                    SELECT 'site', '', COUNT(*), COALESCE(SUM(byte_size), 0),
                           COALESCE(SUM(byte_size - received), 0)
                    FROM meal_photo_backups WHERE deleted = false
                    """
                ).all()
            )
            actual = {
                row
                for row in db.exec_driver_sql(
                    "SELECT scope, scope_id, object_count, byte_size, pending_bytes "
                    "FROM photo_quotas"
                ).all()
                # Empty user rows are retained for future uploads; only the
                # singleton site row is mandatory when no active photos exist.
                if row[0] != "user" or any(row[2:])
            }
        if actual != expected:
            missing = sorted(expected - actual)
            extra = sorted(actual - expected)
            raise SystemExit(f"photo quota mismatch: missing={missing} extra={extra}")
        print(f"photo quota consistent: {len(actual)} scope rows")
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
