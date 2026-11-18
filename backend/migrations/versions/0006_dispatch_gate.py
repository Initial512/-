"""Require external dispatch authorization after upgrade."""

from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("ai_control", sa.Column("dispatch_epoch", sa.String(36)))
    op.add_column("ai_control", sa.Column("dispatch_db_identity", sa.String(80)))
    op.add_column(
        "ai_control",
        sa.Column(
            "dispatch_reviewed", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )


def downgrade():
    raise RuntimeError("Downgrade would remove dispatch recovery protection")
