"""Store encrypted, resumable meal photo objects separately from health records."""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "meal_photo_backups",
        sa.Column(
            "user_id", sa.String(36), sa.ForeignKey("users.id"), primary_key=True
        ),
        sa.Column("meal_id", sa.String(128), primary_key=True),
        sa.Column("photo_id", sa.String(64), primary_key=True),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
        sa.Column("received", sa.Integer(), nullable=False),
        sa.Column("deleted", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "meal_photo_chunks",
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("meal_id", sa.String(128), primary_key=True),
        sa.Column("photo_id", sa.String(64), primary_key=True),
        sa.Column("offset", sa.Integer(), primary_key=True),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "meal_id", "photo_id"],
            [
                "meal_photo_backups.user_id",
                "meal_photo_backups.meal_id",
                "meal_photo_backups.photo_id",
            ],
            ondelete="CASCADE",
        ),
    )


def downgrade():
    op.drop_table("meal_photo_chunks")
    op.drop_table("meal_photo_backups")
