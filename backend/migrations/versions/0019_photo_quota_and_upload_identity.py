
import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade():
    if op.get_bind().dialect.name == "postgresql":
        # Refuse to backfill across an old photo writer: users covers account
        # maintenance/deletion, health_records covers meal push/reset, and the
        # photo tables cover upload/chunk writers. NOWAIT rolls the migration
        # back instead of publishing counters from a moving snapshot.
        op.execute(
            "LOCK TABLE users, health_records, meal_photo_backups, "
            "meal_photo_chunks IN SHARE ROW EXCLUSIVE MODE NOWAIT"
        )
    op.create_table(
        "photo_quotas",
        sa.Column("scope", sa.String(8), primary_key=True),
        sa.Column("scope_id", sa.String(36), primary_key=True),
        sa.Column("object_count", sa.BigInteger(), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("pending_bytes", sa.BigInteger(), nullable=False),
        sa.CheckConstraint(
            "object_count >= 0 AND byte_size >= 0 AND pending_bytes >= 0"
        ),
    )
    op.execute(
        """
        INSERT INTO photo_quotas (scope, scope_id, object_count, byte_size, pending_bytes)
        SELECT 'user', user_id, COUNT(*), SUM(byte_size), SUM(byte_size - received)
        FROM meal_photo_backups
        WHERE deleted = false
        GROUP BY user_id
        """
    )
    op.execute(
        """
        INSERT INTO photo_quotas (scope, scope_id, object_count, byte_size, pending_bytes)
        SELECT 'site', '', COUNT(*), COALESCE(SUM(byte_size), 0),
               COALESCE(SUM(byte_size - received), 0)
        FROM meal_photo_backups
        WHERE deleted = false
        """
    )
    op.add_column("meal_photo_backups", sa.Column("upload_id", sa.String(36)))
    op.add_column("meal_photo_backups", sa.Column("generation", sa.Integer()))
    op.add_column("meal_photo_backups", sa.Column("meal_revision", sa.Integer()))


def downgrade():
    op.drop_column("meal_photo_backups", "meal_revision")
    op.drop_column("meal_photo_backups", "generation")
    op.drop_column("meal_photo_backups", "upload_id")
    op.drop_table("photo_quotas")
