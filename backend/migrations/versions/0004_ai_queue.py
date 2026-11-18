"""Expand AI tombstones and add persistent mock queue and synthetic accounting."""

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    checks = sa.inspect(bind).get_check_constraints("ai_requests")
    # M1's constraint had no explicit name; SQLite batch reflection needs one.
    convention = {"ck": "ck_%(table_name)s_state"}
    with op.batch_alter_table("ai_requests", naming_convention=convention) as batch:
        for check in checks:
            if "state" in check["sqltext"]:
                batch.drop_constraint(
                    check["name"] or "ck_ai_requests_state", type_="check"
                )
        batch.alter_column("state", existing_type=sa.String(20), type_=sa.String(24))
        batch.create_check_constraint(
            "ck_ai_request_state",
            "state IN ('accepted','queued','dispatching','succeeded','failed','cancelled','delivery_uncertain')",
        )
        batch.add_column(
            sa.Column("fence", sa.Integer(), nullable=False, server_default="0")
        )
        batch.add_column(sa.Column("lease_owner", sa.String(64), nullable=True))
        batch.add_column(sa.Column("lease_until", sa.Integer(), nullable=True))
        batch.add_column(
            sa.Column("created_at", sa.Integer(), nullable=False, server_default="0")
        )
        batch.add_column(sa.Column("expires_at", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("error_code", sa.String(40), nullable=True))
        batch.add_column(
            sa.Column(
                "delivery", sa.String(12), nullable=False, server_default="not_sent"
            )
        )
        batch.create_index("ix_ai_requests_created_at", ["created_at"])
        batch.create_index(
            "ix_ai_requests_queue", ["state", "created_at", "lease_until"]
        )
    op.execute("UPDATE ai_requests SET delivery='sent' WHERE state='succeeded'")
    # Frozen table definitions: do not import mutable runtime metadata here.
    money = sa.Numeric(24, 0)
    op.create_table(
        "ai_control",
        sa.Column("id", sa.String(20), primary_key=True),
        sa.Column("dispatch_enabled", sa.Boolean(), nullable=False),
        sa.Column("reason", sa.String(40), nullable=False),
        sa.Column("price_version", sa.String(40), nullable=True),
    )
    op.create_table(
        "provider_prices",
        sa.Column("version", sa.String(40), primary_key=True),
        sa.Column("provider", sa.String(20), nullable=False),
        sa.Column("model", sa.String(50), nullable=False),
        sa.Column("currency", sa.String(8), nullable=False),
        sa.Column("synthetic", sa.Boolean(), nullable=False),
        sa.Column("input_hit", money, nullable=False),
        sa.Column("input_miss", money, nullable=False),
        sa.Column("output", money, nullable=False),
        sa.Column("input_cap", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "input_hit >= 0 AND input_miss > 0 AND output > 0 AND input_cap > 0"
        ),
    )
    op.create_table(
        "budget_accounts",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("scope", sa.String(10), nullable=False),
        sa.Column("scope_id", sa.String(36), nullable=False),
        sa.Column("currency", sa.String(8), nullable=False),
        sa.Column("limit_amount", money, nullable=False),
        sa.Column("reserved_amount", money, nullable=False),
        sa.Column("spent_amount", money, nullable=False),
        sa.UniqueConstraint("scope", "scope_id"),
        sa.CheckConstraint("scope IN ('user','global')"),
        sa.CheckConstraint(
            "limit_amount >= 0 AND reserved_amount >= 0 AND spent_amount >= 0"
        ),
    )
    op.create_table(
        "ai_reservations",
        sa.Column(
            "request_id",
            sa.String(36),
            sa.ForeignKey("ai_requests.id"),
            primary_key=True,
        ),
        sa.Column(
            "price_version",
            sa.String(40),
            sa.ForeignKey("provider_prices.version"),
            nullable=False,
        ),
        sa.Column(
            "user_budget_id",
            sa.String(64),
            sa.ForeignKey("budget_accounts.id"),
            nullable=False,
        ),
        sa.Column(
            "global_budget_id",
            sa.String(64),
            sa.ForeignKey("budget_accounts.id"),
            nullable=False,
        ),
        sa.Column("amount", money, nullable=False),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("actual", money, nullable=True),
        sa.CheckConstraint("state IN ('held','unknown','settled','released')"),
        sa.CheckConstraint("amount > 0"),
    )
    op.create_table(
        "ai_attempts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "request_id",
            sa.String(36),
            sa.ForeignKey("ai_requests.id"),
            nullable=False,
            unique=True,
        ),
        sa.Column("attempt_no", sa.Integer(), nullable=False),
        sa.Column("fence", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(24), nullable=False),
        sa.Column("started_at", sa.Integer(), nullable=False),
        sa.Column("finished_at", sa.Integer(), nullable=True),
        sa.Column("error_code", sa.String(40), nullable=True),
        sa.UniqueConstraint("request_id", "attempt_no"),
        sa.CheckConstraint("attempt_no = 1"),
    )
    op.create_table(
        "ai_payloads",
        sa.Column(
            "request_id",
            sa.String(36),
            sa.ForeignKey("ai_requests.id"),
            primary_key=True,
        ),
        sa.Column("body", sa.JSON(), nullable=False),
        sa.Column("expires_at", sa.Integer(), nullable=False),
    )
    op.create_index("ix_ai_payloads_expires_at", "ai_payloads", ["expires_at"])
    op.create_table(
        "ai_results",
        sa.Column(
            "request_id",
            sa.String(36),
            sa.ForeignKey("ai_requests.id"),
            primary_key=True,
        ),
        sa.Column("raw_response", sa.JSON(), nullable=False),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("validation_status", sa.String(48), nullable=False),
        sa.Column("expires_at", sa.Integer(), nullable=False),
    )
    op.create_index("ix_ai_results_expires_at", "ai_results", ["expires_at"])
    op.create_table(
        "cost_ledger",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "request_id", sa.String(36), sa.ForeignKey("ai_requests.id"), nullable=False
        ),
        sa.Column(
            "attempt_id", sa.String(36), sa.ForeignKey("ai_attempts.id"), nullable=True
        ),
        sa.Column(
            "budget_id",
            sa.String(64),
            sa.ForeignKey("budget_accounts.id"),
            nullable=False,
        ),
        sa.Column("event", sa.String(12), nullable=False),
        sa.Column("amount", money, nullable=False),
        sa.Column(
            "price_version",
            sa.String(40),
            sa.ForeignKey("provider_prices.version"),
            nullable=False,
        ),
        sa.Column("usage", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.UniqueConstraint("request_id", "budget_id", "event"),
        sa.CheckConstraint("amount >= 0"),
        sa.CheckConstraint("event IN ('reserve','settle','release','unknown')"),
    )


def downgrade():
    raise RuntimeError("Destructive downgrade disabled; preserve ledger and tombstones")
