"""Store explicit, versioned account agreements."""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "account_agreements",
        sa.Column(
            "user_id", sa.String(36), sa.ForeignKey("users.id"), primary_key=True
        ),
        sa.Column("terms_version", sa.String(40), primary_key=True),
        sa.Column("privacy_version", sa.String(40), primary_key=True),
        sa.Column("accepted_at", sa.Integer(), nullable=False),
        if_not_exists=True,
    )


def downgrade():
    op.drop_table("account_agreements")
