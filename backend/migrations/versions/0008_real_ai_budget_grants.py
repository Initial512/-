"""Append-only reviewed CNY budget grants for continuous real AI."""

from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "ai_budget_grants",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("scope", sa.String(20), nullable=False),
        sa.Column("period", sa.String(10), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=True),
        sa.Column("currency", sa.String(8), nullable=False),
        sa.Column("amount", sa.Numeric(24, 0), nullable=False),
        sa.Column("reviewer", sa.String(64), nullable=False),
        sa.Column("reason", sa.String(40), nullable=False),
        sa.Column("review_ref", sa.String(80), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("amount > 0"),
        sa.CheckConstraint("scope IN ('global','user_daily_default','user')"),
    )
    op.create_index("ix_ai_budget_grants_period", "ai_budget_grants", ["period"])
    # Frozen SQL, same guard function as 0005.
    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """CREATE OR REPLACE FUNCTION guard_ai_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable AI audit row' USING ERRCODE='23000'; END; $$"""
        )
        op.execute(
            "CREATE TRIGGER ai_budget_grants_immutable BEFORE UPDATE OR DELETE ON ai_budget_grants FOR EACH ROW EXECUTE FUNCTION guard_ai_immutable()"
        )
    else:
        for action in ("UPDATE", "DELETE"):
            op.execute(
                f"CREATE TRIGGER ai_budget_grants_immutable_{action.lower()} BEFORE {action} ON ai_budget_grants BEGIN SELECT RAISE(ABORT,'immutable AI audit row'); END"
            )


def downgrade():
    raise RuntimeError("Destructive downgrade disabled; preserve financial audit")
