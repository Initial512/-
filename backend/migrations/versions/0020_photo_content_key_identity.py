
import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade():
    # NULL keeps pre-identity uploads conservative: InvalidTag alone is not proof of corruption.
    op.add_column("meal_photo_backups", sa.Column("content_kid", sa.String(16)))


def downgrade():
    op.drop_column("meal_photo_backups", "content_kid")
