"""M1 isolated mock request store; no client SQLite migrations."""

from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "ai_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("owner", sa.String(64), nullable=False),
        sa.Column("operation_id", sa.String(36), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("state", sa.String(20), nullable=False),
        sa.Column("prompt_version", sa.String(40), nullable=False),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("acked", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("owner", "operation_id"),
        sa.CheckConstraint("state IN ('queued','succeeded','cancelled')"),
    )


def downgrade():
    raise RuntimeError(
        "Destructive downgrade disabled; restore an isolated backup instead"
    )
