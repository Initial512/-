"""Encrypted account-scoped health records, versions and synchronization metadata."""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

ENTITY_CHECK = "entity_type IN ('profile','nutrition_plan','meal','weight_entry')"


def user_column():
    return sa.Column(
        "user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False
    )


def upgrade():
    op.create_table(
        "health_sync_consents",
        user_column(),
        sa.Column("device_id", sa.String(100), nullable=False),
        sa.Column("privacy_version", sa.String(40), nullable=False),
        sa.Column("accepted_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "device_id", "privacy_version"),
    )
    op.create_table(
        "health_sync_heads",
        user_column(),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("cursor", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("user_id"),
    )
    op.create_table(
        "health_records",
        user_column(),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("entity_id", sa.String(128), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("deleted", sa.Boolean(), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("confirmed_order", sa.BigInteger(), nullable=True),
        sa.Column("updated_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "entity_type", "entity_id"),
        sa.CheckConstraint(ENTITY_CHECK),
        sa.CheckConstraint("revision >= 1"),
    )
    op.create_table(
        "health_record_versions",
        user_column(),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("entity_id", sa.String(128), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("deleted", sa.Boolean(), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("operation_id", sa.String(36), nullable=False),
        sa.Column("confirmed_order", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "entity_type", "entity_id", "revision"),
        sa.CheckConstraint(ENTITY_CHECK),
        sa.CheckConstraint("revision >= 1"),
    )
    op.create_table(
        "health_sync_changes",
        user_column(),
        sa.Column("cursor", sa.BigInteger(), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("entity_id", sa.String(128), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "cursor"),
        sa.CheckConstraint("cursor > 0"),
    )
    op.create_table(
        "health_sync_batches",
        user_column(),
        sa.Column("batch_id", sa.String(36), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "batch_id"),
    )
    op.create_table(
        "health_sync_operations",
        user_column(),
        sa.Column("operation_id", sa.String(36), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("entity_id", sa.String(128), nullable=False),
        sa.Column("result_status", sa.String(12), nullable=False),
        sa.Column("result_revision", sa.Integer(), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "operation_id"),
    )
    op.create_table(
        "health_sync_batch_results",
        user_column(),
        sa.Column("batch_id", sa.String(36), nullable=False),
        sa.Column("operation_id", sa.String(36), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("entity_id", sa.String(128), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "batch_id", "operation_id"),
    )
    op.create_table(
        "health_sync_conflicts",
        sa.Column("id", sa.String(36), primary_key=True),
        user_column(),
        sa.Column("operation_id", sa.String(36), nullable=False),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("entity_id", sa.String(128), nullable=False),
        sa.Column("base_revision", sa.Integer(), nullable=False),
        sa.Column("current_revision", sa.Integer(), nullable=False),
        sa.Column("incoming_revision", sa.Integer(), nullable=False),
        sa.Column("incoming_deleted", sa.Boolean(), nullable=False),
        sa.Column("incoming_payload", sa.JSON(), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(40), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.UniqueConstraint("user_id", "operation_id"),
    )
    op.create_index(
        "ix_health_sync_conflicts_user_id", "health_sync_conflicts", ["user_id"]
    )
    op.create_table(
        "health_sync_snapshots",
        sa.Column("id", sa.String(36), primary_key=True),
        user_column(),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("cursor", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
    )
    op.create_index(
        "ix_health_sync_snapshots_user_id", "health_sync_snapshots", ["user_id"]
    )
    op.create_table(
        "health_sync_snapshot_items",
        sa.Column(
            "snapshot_id",
            sa.String(36),
            sa.ForeignKey("health_sync_snapshots.id"),
            nullable=False,
        ),
        sa.Column("position", sa.Integer(), nullable=False),
        user_column(),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("entity_id", sa.String(128), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("snapshot_id", "position"),
    )
    op.create_index(
        "ix_health_sync_snapshot_items_user_id",
        "health_sync_snapshot_items",
        ["user_id"],
    )
    op.create_table(
        "health_sync_resets",
        user_column(),
        sa.Column("operation_id", sa.String(36), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "operation_id"),
    )


def downgrade():
    for table in (
        "health_sync_resets",
        "health_sync_snapshot_items",
        "health_sync_snapshots",
        "health_sync_conflicts",
        "health_sync_batch_results",
        "health_sync_operations",
        "health_sync_batches",
        "health_sync_changes",
        "health_record_versions",
        "health_records",
        "health_sync_heads",
        "health_sync_consents",
    ):
        op.drop_table(table)
