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
