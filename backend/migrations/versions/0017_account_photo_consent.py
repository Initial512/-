"""Give each explicit account photo consent a distinct upload receipt."""

from alembic import op
import sqlalchemy as sa

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("health_sync_consents", sa.Column("photo_receipt", sa.String(36)))


def downgrade():
    op.drop_column("health_sync_consents", "photo_receipt")
