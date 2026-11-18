"""Add real-user idempotency while retaining legacy owner uniqueness."""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("ai_requests") as batch:
        batch.create_unique_constraint(
            "uq_ai_requests_user_operation", ["user_id", "operation_id"]
        )


def downgrade():
    raise RuntimeError("Destructive downgrade disabled")
