"""Bound queue reservation candidates and overdue account cleanup lookups."""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index(
        "ix_ai_reservations_state_price",
        "ai_reservations",
        ["state", "price_version"],
        if_not_exists=True,
    )
    op.create_index(
        "ix_users_deleting_overdue",
        "users",
        ["delete_after"],
        if_not_exists=True,
        sqlite_where=sa.text("status = 'deleting'"),
        postgresql_where=sa.text("status = 'deleting'"),
    )


def downgrade():
    op.drop_index("ix_users_deleting_overdue", table_name="users", if_exists=True)
    op.drop_index(
        "ix_ai_reservations_state_price", table_name="ai_reservations", if_exists=True
    )
