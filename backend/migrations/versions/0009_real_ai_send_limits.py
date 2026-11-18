"""Independent, monotonic real-send count limits (append-only audit)."""

from alembic import op
import sqlalchemy as sa

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

KINDS = "kind IN ('recognition','recipe')"


def upgrade():
    op.create_table(
        "ai_send_grants",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("limit_id", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=True),
        sa.Column("sends", sa.Integer(), nullable=False),
        sa.Column("reviewer", sa.String(64), nullable=False),
        sa.Column("reason", sa.String(40), nullable=False),
        sa.Column("review_ref", sa.String(80), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("sends > 0 AND sends <= 100", name="ck_ai_send_grant_sends"),
        sa.CheckConstraint(KINDS, name="ck_ai_send_grant_kind"),
    )
    op.create_index("ix_ai_send_grants_limit_id", "ai_send_grants", ["limit_id"])
    op.create_table(
        "ai_send_limits",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=True),
        sa.Column("granted", sa.Integer(), nullable=False),
        sa.Column("used", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "used >= 0 AND granted >= 0 AND used <= granted",
            name="ck_ai_send_limit_bounds",
        ),
        sa.CheckConstraint(KINDS, name="ck_ai_send_limit_kind"),
    )
    op.create_table(
        "ai_send_consumptions",
        sa.Column(
            "request_id",
            sa.String(36),
            sa.ForeignKey("ai_requests.id"),
            primary_key=True,
        ),
        sa.Column(
            "limit_id",
            sa.String(64),
            sa.ForeignKey("ai_send_limits.id"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
    )
    op.create_index(
        "ix_ai_send_consumptions_limit_id", "ai_send_consumptions", ["limit_id"]
    )
    # Frozen SQL (same text as app.immutability at revision 0009).
    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """CREATE OR REPLACE FUNCTION guard_ai_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable AI audit row' USING ERRCODE='23000'; END; $$"""
        )
        for name in ("ai_send_grants", "ai_send_consumptions"):
            op.execute(
                f"CREATE TRIGGER {name}_immutable BEFORE UPDATE OR DELETE ON {name} FOR EACH ROW EXECUTE FUNCTION guard_ai_immutable()"
            )
        op.execute(
            """CREATE OR REPLACE FUNCTION guard_ai_send_limit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'immutable AI send limit' USING ERRCODE='23000'; END IF; IF NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.granted < OLD.granted OR NEW.used < OLD.used THEN RAISE EXCEPTION 'AI send limit is monotonic' USING ERRCODE='23000'; END IF; RETURN NEW; END; $$"""
        )
        op.execute(
            "CREATE TRIGGER ai_send_limits_monotonic BEFORE UPDATE OR DELETE ON ai_send_limits FOR EACH ROW EXECUTE FUNCTION guard_ai_send_limit()"
        )
    else:
        for name in ("ai_send_grants", "ai_send_consumptions"):
            for action in ("UPDATE", "DELETE"):
                op.execute(
                    f"CREATE TRIGGER {name}_immutable_{action.lower()} BEFORE {action} ON {name} BEGIN SELECT RAISE(ABORT,'immutable AI audit row'); END"
                )
        op.execute(
            "CREATE TRIGGER ai_send_limits_no_delete BEFORE DELETE ON ai_send_limits BEGIN SELECT RAISE(ABORT,'immutable AI send limit'); END"
        )
        op.execute(
            "CREATE TRIGGER ai_send_limits_monotonic BEFORE UPDATE ON ai_send_limits WHEN NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.user_id IS NOT OLD.user_id OR NEW.granted < OLD.granted OR NEW.used < OLD.used BEGIN SELECT RAISE(ABORT,'AI send limit is monotonic'); END"
        )


def downgrade():
    raise RuntimeError("Destructive downgrade disabled; preserve send audit")
