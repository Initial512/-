"""Store sealed recognition JPEG bytes beside the JSON payload body."""

import sqlalchemy as sa
from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

# Rows code before 0021 cannot open or would lose bytes for. The PostgreSQL
# predicate is also the drain query in ops/README.md.
JPEG_ROWS = {
    "postgresql": "image IS NOT NULL OR body->>'_sealed' = 'aes256gcm-jpeg-v1'",
    "sqlite": "image IS NOT NULL"
    " OR json_extract(body, '$._sealed') = 'aes256gcm-jpeg-v1'",
}


def upgrade():
    # NULL keeps every existing JSON payload as it is; workers still dispatch them.
    op.add_column("ai_payloads", sa.Column("image", sa.LargeBinary(), nullable=True))


def downgrade():
    # Fence first, then check and drop in the same transaction, so no payload
    # write can land between the check and the drop. A writer already in flight
    # makes the fence fail and the downgrade roll back; a later one waits and
    # then fails on the dropped column.
    dialect = op.get_bind().dialect.name
    if dialect == "postgresql":
        op.execute("LOCK TABLE ai_payloads IN ACCESS EXCLUSIVE MODE NOWAIT")
    else:
        # A write opens the SQLite transaction and holds the database write lock.
        op.execute("UPDATE ai_payloads SET expires_at = expires_at WHERE 0 = 1")
    remaining = (
        op.get_bind()
        .execute(
            sa.text(f"SELECT 1 FROM ai_payloads WHERE {JPEG_ROWS[dialect]} LIMIT 1")
        )
        .first()
    )
    if remaining:
        # Drain them with 0021 workers (or let them expire) instead of dropping
        # queued user content.
        raise RuntimeError("jpeg-v1 recognition payloads remain; drain them first")
    op.drop_column("ai_payloads", "image")
