"""Focused regression tests for authorization and the provider send boundary."""

from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy.orm import Session

from app.auth import Fault
from app.db import AIControl
from app.gateway_provider import FakeProvider
from app.worker import Worker
from test_queue import authenv, env, reservation, status, submit  # noqa: F401


@pytest.mark.parametrize("marker", [None, "malformed", "other_epoch", "symlink"])
def test_marker_blocks_worker_api_and_cleanup(env, marker):  # noqa: F811
    request_id = submit(env)
    path = Path(env.queue.cfg.dispatch_marker_file)
    if marker == "symlink":
        moved = path.rename(path.with_suffix(".original"))
        path.symlink_to(moved)
    elif marker is None:
        path.unlink()
    else:
        path.write_text(str(uuid4()) if marker == "other_epoch" else marker)

    fake = FakeProvider()
    with pytest.raises(Fault, match="dispatch_isolated"):
        Worker(env.queue, fake).run_one()
    original_now = env.now[0]
    env.now[0] += env.queue.cfg.payload_ttl_seconds + 1
    with pytest.raises(Fault, match="dispatch_isolated"):
        env.queue.recover_and_clean()
    env.now[0] = original_now
    assert status(env, request_id, "/cancel").status_code == 503
    assert status(env, request_id).json()["state"] == "queued"
    assert reservation(env, request_id)[0] == "held"
    assert fake.calls == 0


def test_database_binding_is_checked_with_correct_marker(env):  # noqa: F811
    submit(env)
    with Session(env.engine) as db, db.begin():
        db.get(AIControl, "global").dispatch_db_identity = "wrong-database"
    fake = FakeProvider()
    with pytest.raises(Fault, match="dispatch_isolated"):
        Worker(env.queue, fake).run_one()
    with pytest.raises(Fault, match="dispatch_isolated"):
        env.queue.resume_reviewed()
    assert fake.calls == 0


def test_bootstrap_cannot_approve_old_queued_tasks(env):  # noqa: F811
    request_id = submit(env)
    with Session(env.engine) as db, db.begin():
        control = db.get(AIControl, "global")
        control.dispatch_epoch = control.dispatch_db_identity = None
        control.dispatch_reviewed = False
    with pytest.raises(Fault, match="dispatch_review_required"):
        env.queue.authorize_empty()
    with pytest.raises(Fault, match="dispatch_isolated"):
        env.queue.resume_reviewed()
    assert status(env, request_id).json()["state"] == "queued"


def test_marker_removed_after_commit_blocks_provider(env):  # noqa: F811
    request_id = submit(env)
    marker = Path(env.queue.cfg.dispatch_marker_file)
    fake = FakeProvider()

    def isolate(stage):
        if stage == "dispatch_marked":
            marker.rename(marker.with_suffix(".offline"))

    with pytest.raises(Fault, match="dispatch_isolated"):
        Worker(env.queue, fake).run_one(hook=isolate)
    assert status(env, request_id).json()["state"] == "dispatching"
    marker.write_text(str(uuid4()))
    assert env.queue.quarantine_restored() == 1
    assert env.queue.quarantine_restored() == 0
    env.queue.resume_reviewed()
    assert not Worker(env.queue, fake).run_one()
    assert reservation(env, request_id)[0] == "unknown"
    assert fake.calls == 0


def test_cached_marker_is_reparsed_on_content_change_and_atomic_replace(
    tmp_path, monkeypatch
):
    from app import dispatch_gate, private_files
    from unittest.mock import Mock

    marker = tmp_path / "epoch"
    first, second, third = (str(uuid4()) for _ in range(3))
    marker.write_text(first)
    parse = Mock(wraps=dispatch_gate._epoch_cache._parse)
    monkeypatch.setattr(dispatch_gate._epoch_cache, "_parse", parse)
    assert dispatch_gate.deployment_epoch(marker) == first
    assert dispatch_gate.deployment_epoch(marker) == first
    assert parse.call_count == 1

    with monkeypatch.context() as coarse_metadata:
        coarse_metadata.setattr(
            private_files,
            "_fingerprint",
            lambda info: (info.st_ino, info.st_size),
        )
        assert dispatch_gate.deployment_epoch(marker) == first
        marker.write_text(second)
        assert dispatch_gate.deployment_epoch(marker) == second
    staging = marker.with_suffix(".new")
    staging.write_text(third)
    staging.replace(marker)
    assert dispatch_gate.deployment_epoch(marker) == third
    assert parse.call_count == 4

    real_open = private_files.os.open

    def denied(path, *args, **kwargs):
        if path == marker:
            raise PermissionError
        return real_open(path, *args, **kwargs)

    monkeypatch.setattr(private_files.os, "open", denied)
    with pytest.raises(Fault, match="dispatch_isolated"):
        dispatch_gate.deployment_epoch(marker)


def test_postgres_binding_cache_is_transaction_epoch_and_time_bound(env, monkeypatch):  # noqa: F811
    from app import dispatch_gate
    from unittest.mock import Mock

    if env.engine.dialect.name != "postgresql":
        pytest.skip("real PostgreSQL identity")
    now = [0.0]
    monkeypatch.setattr(dispatch_gate, "monotonic", lambda: now[0])
    real_identity = dispatch_gate.database_identity
    lookup = Mock(wraps=real_identity)
    monkeypatch.setattr(dispatch_gate, "database_identity", lookup)
    path = Path(env.queue.cfg.dispatch_marker_file)
    with Session(env.engine) as db:
        with db.begin():
            row = db.get(AIControl, "global")
            dispatch_gate.require_binding(db, row, path)
            dispatch_gate.require_binding(db, row, path)
            assert lookup.call_count == 1
            now[0] += 1
            dispatch_gate.require_binding(db, row, path)
            assert lookup.call_count == 2
            new_epoch = str(uuid4())
            path.write_text(new_epoch)
            row.dispatch_epoch = new_epoch
            dispatch_gate.require_binding(db, row, path)
            assert lookup.call_count == 3

        # The next transaction must validate even if the same connection is reused.
        lookup.side_effect = lambda _: "different-database"
        with db.begin(), pytest.raises(Fault, match="dispatch_isolated"):
            dispatch_gate.require_binding(db, db.get(AIControl, "global"), path)
        assert lookup.call_count == 4
