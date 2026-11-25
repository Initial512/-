"""Accelerate AI creation frequency checks and expired authentication cleanup."""

from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None

INDEXES = (
    ("ix_ai_requests_user_created", "ai_requests", ["user_id", "created_at"]),
    ("ix_auth_challenges_expires_id", "auth_challenges", ["expires", "id"]),
    ("ix_auth_sessions_refresh_expires_id", "auth_sessions", ["refresh_expires", "id"]),
    ("ix_auth_rate_limits_window_key", "auth_rate_limits", ["window", "key"]),
)


def upgrade():
    for name, table, columns in INDEXES:
        op.create_index(name, table, columns, if_not_exists=True)


def downgrade():
    for name, table, _ in reversed(INDEXES):
        op.drop_index(name, table_name=table, if_exists=True)
