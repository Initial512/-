"""Append-only pricing/reconciliation; retain all existing tasks and ledger rows."""

from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("ai_requests") as batch:
        batch.add_column(sa.Column("reconciled_at", sa.Integer(), nullable=True))
    checks = sa.inspect(op.get_bind()).get_check_constraints("provider_prices")
    with op.batch_alter_table(
        "provider_prices", naming_convention={"ck": "ck_provider_prices_amounts"}
    ) as batch:
        for check in checks:
            if "input_cap" in check["sqltext"]:
                batch.drop_constraint(
                    check["name"] or "ck_provider_prices_amounts", type_="check"
                )
        batch.alter_column("input_cap", existing_type=sa.Integer(), nullable=True)
        batch.add_column(
            sa.Column(
                "unit",
                sa.String(32),
                nullable=False,
                server_default="synthetic_microcredit",
            )
        )
        batch.add_column(sa.Column("source", sa.JSON(), nullable=True))
        batch.create_check_constraint(
            "ck_price_amounts",
            "input_hit >= 0 AND input_miss > 0 AND output > 0 AND (input_cap IS NULL OR input_cap > 0)",
        )
    money = sa.Numeric(24, 0)
    op.create_table(
        "ai_reconciliations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "request_id", sa.String(36), sa.ForeignKey("ai_requests.id"), nullable=False
        ),
        sa.Column("actual", money, nullable=False),
        sa.Column("operator", sa.String(64), nullable=False),
        sa.Column("reason", sa.String(50), nullable=False),
        sa.Column("evidence_kind", sa.String(32), nullable=False),
        sa.Column("evidence_ref", sa.String(80), nullable=False),
        sa.Column("evidence_digest", sa.String(64), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("actual >= 0"),
    )
    op.create_index(
        "ix_ai_reconciliations_request_id", "ai_reconciliations", ["request_id"]
    )
    op.create_table(
        "cost_adjustments",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "reconciliation_id",
            sa.String(36),
            sa.ForeignKey("ai_reconciliations.id"),
            nullable=False,
        ),
        sa.Column(
            "request_id", sa.String(36), sa.ForeignKey("ai_requests.id"), nullable=False
        ),
        sa.Column(
            "budget_id",
            sa.String(64),
            sa.ForeignKey("budget_accounts.id"),
            nullable=False,
        ),
        sa.Column("reserved_delta", money, nullable=False),
        sa.Column("spent_delta", money, nullable=False),
        sa.Column(
            "price_version",
            sa.String(40),
            sa.ForeignKey("provider_prices.version"),
            nullable=False,
        ),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.UniqueConstraint("reconciliation_id", "budget_id"),
    )
    # Frozen SQL in the migration, independent from future runtime definitions.
    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """CREATE OR REPLACE FUNCTION guard_ai_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable AI audit row' USING ERRCODE='23000'; END; $$"""
        )
        for name in (
            "provider_prices",
            "cost_ledger",
            "ai_reconciliations",
            "cost_adjustments",
        ):
            op.execute(
                f"CREATE TRIGGER {name}_immutable BEFORE UPDATE OR DELETE ON {name} FOR EACH ROW EXECUTE FUNCTION guard_ai_immutable()"
            )
    else:
        for name in (
            "provider_prices",
            "cost_ledger",
            "ai_reconciliations",
            "cost_adjustments",
        ):
            for action in ("UPDATE", "DELETE"):
                op.execute(
                    f"CREATE TRIGGER {name}_immutable_{action.lower()} BEFORE {action} ON {name} BEGIN SELECT RAISE(ABORT,'immutable AI audit row'); END"
                )


def downgrade():
    raise RuntimeError("Destructive downgrade disabled; preserve financial audit")
