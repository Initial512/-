"""Enable accounts previously waiting for email verification."""

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("UPDATE users SET status = 'active' WHERE status = 'pending_verification'")


def downgrade():
    raise RuntimeError("Previous pending and active accounts cannot be distinguished")
