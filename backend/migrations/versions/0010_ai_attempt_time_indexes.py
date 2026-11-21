"""Index attempt windows used by the queue and the anomaly stop."""

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade():
    # SQLite may persist one DDL statement before Alembic records the revision.
    op.create_index(
        "ix_ai_attempts_finished_at", "ai_attempts", ["finished_at"], if_not_exists=True
    )
    op.create_index(
        "ix_ai_attempts_started_at", "ai_attempts", ["started_at"], if_not_exists=True
    )


def downgrade():
    op.drop_index("ix_ai_attempts_started_at", table_name="ai_attempts", if_exists=True)
    op.drop_index("ix_ai_attempts_finished_at", table_name="ai_attempts", if_exists=True)
