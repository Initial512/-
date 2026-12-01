"""Store sealed recognition JPEG bytes beside the JSON payload body."""

import sqlalchemy as sa
from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade():
    # NULL keeps every existing JSON payload as it is; workers still dispatch them.
    op.add_column("ai_payloads", sa.Column("image", sa.LargeBinary(), nullable=True))


def downgrade():
    # Code before 0021 cannot open jpeg-v1 payloads. Let workers drain them (or
    # let them expire) first instead of dropping queued user content.
    if (
        op.get_bind()
        .execute(sa.text("SELECT 1 FROM ai_payloads WHERE image IS NOT NULL LIMIT 1"))
        .first()
    ):
        raise RuntimeError("jpeg-v1 recognition payloads remain; drain them first")
    op.drop_column("ai_payloads", "image")
