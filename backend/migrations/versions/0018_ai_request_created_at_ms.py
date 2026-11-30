"""Store millisecond enqueue timestamps for AI queue wait observability."""

from alembic import op
import sqlalchemy as sa

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("ai_requests", sa.Column("created_at_ms", sa.BigInteger(), nullable=True))


def downgrade():
    op.drop_column("ai_requests", "created_at_ms")
