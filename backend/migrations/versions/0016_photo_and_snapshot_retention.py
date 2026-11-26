"""Persist the photo verification receipt and index retention deadlines."""

from alembic import op
import sqlalchemy as sa

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("meal_photo_backups", sa.Column("verified_at", sa.Integer()))
    op.add_column(
        "meal_photo_backups",
        sa.Column("updated_at", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index(
        "ix_meal_photo_backups_updated_at", "meal_photo_backups", ["updated_at"]
    )
    op.create_index(
        "ix_health_sync_snapshots_created_at", "health_sync_snapshots", ["created_at"]
    )


def downgrade():
    op.drop_index(
        "ix_health_sync_snapshots_created_at", table_name="health_sync_snapshots"
    )
    op.drop_index("ix_meal_photo_backups_updated_at", table_name="meal_photo_backups")
    op.drop_column("meal_photo_backups", "updated_at")
    op.drop_column("meal_photo_backups", "verified_at")
