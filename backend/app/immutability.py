"""Append-only database enforcement, not just a Python convention."""

from sqlalchemy import event


def protect_table(table):
    @event.listens_for(table, "after_create")
    def create_guards(target, connection, **kwargs):
        name = target.name
        if connection.dialect.name == "postgresql":
            connection.exec_driver_sql(
                """CREATE OR REPLACE FUNCTION guard_ai_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable AI audit row' USING ERRCODE='23000'; END; $$"""
            )
            connection.exec_driver_sql(
                f"CREATE TRIGGER {name}_immutable BEFORE UPDATE OR DELETE ON {name} FOR EACH ROW EXECUTE FUNCTION guard_ai_immutable()"
            )
        elif connection.dialect.name == "sqlite":
            for action in ("UPDATE", "DELETE"):
                connection.exec_driver_sql(
                    f"CREATE TRIGGER {name}_immutable_{action.lower()} BEFORE {action} ON {name} BEGIN SELECT RAISE(ABORT,'immutable AI audit row'); END"
                )


# Monotonic counter guard (ai_send_limits). Frozen SQL shared with migration 0009.
COUNTER_PG_FUNCTION = """CREATE OR REPLACE FUNCTION guard_ai_send_limit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'immutable AI send limit' USING ERRCODE='23000'; END IF; IF NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.granted < OLD.granted OR NEW.used < OLD.used THEN RAISE EXCEPTION 'AI send limit is monotonic' USING ERRCODE='23000'; END IF; RETURN NEW; END; $$"""
COUNTER_PG_TRIGGER = "CREATE TRIGGER ai_send_limits_monotonic BEFORE UPDATE OR DELETE ON ai_send_limits FOR EACH ROW EXECUTE FUNCTION guard_ai_send_limit()"
COUNTER_SQLITE_TRIGGERS = (
    "CREATE TRIGGER ai_send_limits_no_delete BEFORE DELETE ON ai_send_limits BEGIN SELECT RAISE(ABORT,'immutable AI send limit'); END",
    "CREATE TRIGGER ai_send_limits_monotonic BEFORE UPDATE ON ai_send_limits WHEN NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.user_id IS NOT OLD.user_id OR NEW.granted < OLD.granted OR NEW.used < OLD.used BEGIN SELECT RAISE(ABORT,'AI send limit is monotonic'); END",
)


def protect_counter(table):
    @event.listens_for(table, "after_create")
    def create_guards(target, connection, **kwargs):
        if connection.dialect.name == "postgresql":
            connection.exec_driver_sql(COUNTER_PG_FUNCTION)
            connection.exec_driver_sql(COUNTER_PG_TRIGGER)
        elif connection.dialect.name == "sqlite":
            for sql in COUNTER_SQLITE_TRIGGERS:
                connection.exec_driver_sql(sql)
