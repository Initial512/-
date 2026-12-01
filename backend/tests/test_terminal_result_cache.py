"""Terminal result caching regressions on real SQLite or isolated PostgreSQL."""

# ruff: noqa: F811 - imported pytest fixtures are intentionally used by name.

import copy
import gc
import os
import threading
import weakref
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

import app.terminal_result_cache as terminal_cache
from app.content_vault import ContentVault
from app.db import AIRequest, AIResult
from app.gateway_provider import FakeProvider
from app.queue import USER_CANCEL_PENDING
from app.terminal_result_cache import TerminalResultCache
from app.worker import Worker
from test_auth import (  # noqa: F401
    PASSWORD,
    authenv,
    headers,
    login,
    register_ai,
)
from test_provider_safety import enable_vault
from test_queue import env  # noqa: F401
from test_s1_s6_queue import post_recognition


@pytest.fixture(autouse=True)
def clear_terminal_result_cache():
    terminal_cache._CACHE.clear()
    yield
    terminal_cache._CACHE.clear()


def complete(env, body=None):  # noqa: F811
    response, body = post_recognition(env.client, env.tokens, body)
    assert response.status_code == 202, response.text
    assert Worker(env.queue, FakeProvider()).run_one()
    return response.json()["request_id"], body


def request_get(env, request_id, tokens=None):  # noqa: F811
    return env.client.get(
        "/v1/ai/requests/" + request_id,
        headers=headers(tokens or env.tokens) if tokens is not False else {},
    )


def operation_get(env, operation_id, tokens=None):  # noqa: F811
    return env.client.get(
        "/v1/ai/operations/" + operation_id,
        headers=headers(tokens or env.tokens) if tokens is not False else {},
    )


def count_opens(queue, monkeypatch):
    opened = []
    original = queue.vault.open

    def counting_open(value, aad):
        opened.append(aad)
        return original(value, aad)

    monkeypatch.setattr(queue.vault, "open", counting_open)
    return opened


def result_opens(opened):
    return [aad for aad in opened if aad.endswith(":result")]


def test_repeated_gets_share_only_decryption_and_keep_sql(  # noqa: F811
    env, tmp_path, monkeypatch
):
    enable_vault(env, tmp_path)
    request_id, body = complete(env)
    opened = count_opens(env.queue, monkeypatch)
    statements = []

    def capture(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(statement)

    event.listen(env.engine, "before_cursor_execute", capture)
    try:
        responses = []
        sql_calls = []
        for path in (
            "/v1/ai/requests/" + request_id,
            "/v1/ai/operations/" + body["operation_id"],
            "/v1/ai/requests/" + request_id,
            "/v1/ai/operations/" + body["operation_id"],
        ):
            before = len(statements)
            response = env.client.get(path, headers=headers(env.tokens))
            assert response.status_code == 200, response.text
            responses.append(response.json())
            sql_calls.append(len(statements) - before)
    finally:
        event.remove(env.engine, "before_cursor_execute", capture)

    assert all(response == responses[0] for response in responses)
    assert sql_calls == [2, 3, 2, 3]
    assert result_opens(opened) == [request_id + ":result"]
    assert len(terminal_cache._CACHE) == 1


def test_inflight_and_cross_account_never_use_cached_result(  # noqa: F811
    env, tmp_path, monkeypatch
):
    enable_vault(env, tmp_path)
    response, body = post_recognition(env.client, env.tokens)
    request_id = response.json()["request_id"]
    opened = count_opens(env.queue, monkeypatch)
    assert request_get(env, request_id).json()["state"] == "queued"
    assert operation_get(env, body["operation_id"]).json()["state"] == "queued"
    assert result_opens(opened) == []
    assert len(terminal_cache._CACHE) == 0

    assert Worker(env.queue, FakeProvider()).run_one()
    assert request_get(env, request_id).status_code == 200
    assert len(result_opens(opened)) == 1
    other = login(env.auth, register_ai(env.auth))
    assert request_get(env, request_id, tokens=False).status_code == 401
    assert request_get(env, request_id, tokens=other).status_code == 404
    assert operation_get(env, body["operation_id"], tokens=other).status_code == 404
    assert len(result_opens(opened)) == 1

    # A displayed cancellation can still be dispatching; raw state controls eligibility.
    with Session(env.engine) as db, db.begin():
        row = db.get(AIRequest, request_id)
        row.state = "dispatching"
        row.error_code = USER_CANCEL_PENDING
    response = request_get(env, request_id)
    assert response.status_code == 200 and response.json()["state"] == "cancelled"
    assert len(result_opens(opened)) == 2


def test_ttl_expiry_and_lru_capacity_through_get(  # noqa: F811
    env, tmp_path, monkeypatch
):
    clock = [100.0]
    cache = TerminalResultCache(ttl_seconds=5, max_entries=2, clock=lambda: clock[0])
    monkeypatch.setattr(terminal_cache, "_CACHE", cache)
    enable_vault(env, tmp_path)
    tasks = [complete(env) for _ in range(3)]
    opened = count_opens(env.queue, monkeypatch)

    for request_id, _body in tasks:
        assert request_get(env, request_id).status_code == 200
    assert len(result_opens(opened)) == 3
    assert len(cache) == 2

    # The first result was evicted; the third remains cached.
    assert request_get(env, tasks[0][0]).status_code == 200
    assert len(result_opens(opened)) == 4
    assert len(cache) == 2
    clock[0] += 4.9
    assert request_get(env, tasks[2][0]).status_code == 200
    assert len(result_opens(opened)) == 4
    clock[0] += 0.2
    assert request_get(env, tasks[2][0]).status_code == 200
    assert len(result_opens(opened)) == 5
    assert len(cache) <= 2


def test_expiry_and_result_cleanup_override_cached_plaintext(  # noqa: F811
    env, tmp_path, monkeypatch
):
    enable_vault(env, tmp_path)
    request_id, body = complete(env)
    opened = count_opens(env.queue, monkeypatch)
    assert request_get(env, request_id).status_code == 200
    assert len(result_opens(opened)) == 1

    with Session(env.engine) as db, db.begin():
        db.get(AIRequest, request_id).expires_at = env.now[0]
    response = request_get(env, request_id)
    assert response.status_code == 410
    assert response.json()["error"]["code"] == "result_expired"
    assert len(result_opens(opened)) == 1

    with Session(env.engine) as db, db.begin():
        db.get(AIRequest, request_id).expires_at = env.now[0] + 600
        db.get(AIResult, request_id).expires_at = env.now[0] - 1
    env.queue.recover_and_clean()
    with Session(env.engine) as db:
        assert db.get(AIResult, request_id) is None
    response = operation_get(env, body["operation_id"])
    assert response.status_code == 200 and response.json()["result"] is None
    assert len(result_opens(opened)) == 1


def test_ciphertext_change_and_tamper_bypass_cached_plaintext(  # noqa: F811
    env, tmp_path, monkeypatch
):
    enable_vault(env, tmp_path)
    request_id, body = complete(env)
    opened = count_opens(env.queue, monkeypatch)
    original = request_get(env, request_id).json()["result"]
    assert len(result_opens(opened)) == 1

    changed = copy.deepcopy(original)
    changed["model"] = "changed-model"
    with Session(env.engine) as db, db.begin():
        result = db.get(AIResult, request_id)
        result.result = env.queue.vault.seal(changed, request_id + ":result")
    response = operation_get(env, body["operation_id"])
    assert response.status_code == 200
    assert response.json()["result"]["model"] == "changed-model"
    assert len(result_opens(opened)) == 2

    with Session(env.engine) as db, db.begin():
        result = db.get(AIResult, request_id)
        tampered = copy.deepcopy(result.result)
        tampered["ciphertext"] = "AAAA"
        result.result = tampered
    response = request_get(env, request_id)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "content_unavailable"
    assert len(result_opens(opened)) == 3


def test_wrong_or_missing_key_cannot_hit_old_plaintext(  # noqa: F811
    env, tmp_path, monkeypatch
):
    enable_vault(env, tmp_path)
    request_id, _body = complete(env)
    opened = count_opens(env.queue, monkeypatch)
    expected = request_get(env, request_id).json()
    original_vault = env.queue.vault
    assert len(result_opens(opened)) == 1

    wrong_key = tmp_path / "wrong.key"
    wrong_key.write_bytes(os.urandom(32))
    wrong_key.chmod(0o600)
    env.queue.vault = ContentVault(wrong_key)
    response = request_get(env, request_id)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "content_unavailable"

    env.queue.vault = ContentVault()
    assert request_get(env, request_id).status_code == 503
    env.queue.vault = original_vault
    restored = request_get(env, request_id)
    assert restored.status_code == 200 and restored.json() == expected
    assert len(result_opens(opened)) == 1


def test_account_delete_revokes_session_and_cleans_cached_result(  # noqa: F811
    env, tmp_path, monkeypatch
):
    enable_vault(env, tmp_path)
    request_id, _body = complete(env)
    opened = count_opens(env.queue, monkeypatch)
    assert request_get(env, request_id).status_code == 200
    assert len(result_opens(opened)) == 1

    response = env.client.request(
        "DELETE",
        "/v1/me",
        json={"password": PASSWORD},
        headers=headers(env.tokens),
    )
    assert response.status_code == 202, response.text
    assert request_get(env, request_id).status_code == 401
    with Session(env.engine) as db:
        assert db.get(AIResult, request_id) is None
    assert env.queue.access(request_id, env.user)["result"] is None
    assert len(result_opens(opened)) == 1


def test_ack_cancel_and_replay_keep_live_view_behavior(  # noqa: F811
    env, tmp_path, monkeypatch
):
    enable_vault(env, tmp_path)
    request_id, body = complete(env)
    opened = count_opens(env.queue, monkeypatch)
    assert request_get(env, request_id).status_code == 200
    assert len(result_opens(opened)) == 1

    response = env.client.post(
        "/v1/ai/requests/" + request_id + "/ack", headers=headers(env.tokens)
    )
    assert response.status_code == 200 and response.json()["acked"] is True
    assert len(result_opens(opened)) == 2
    current = operation_get(env, body["operation_id"])
    assert current.status_code == 200 and current.json()["acked"] is True
    assert len(result_opens(opened)) == 2

    response = env.client.post(
        "/v1/ai/requests/" + request_id + "/cancel", headers=headers(env.tokens)
    )
    assert response.status_code == 200 and response.json()["state"] == "succeeded"
    assert len(result_opens(opened)) == 3
    replay, _body = post_recognition(env.client, env.tokens, body)
    assert replay.status_code == 202
    assert replay.json()["request_id"] == request_id
    assert replay.json()["acked"] is True
    assert len(result_opens(opened)) == 4


def test_plaintext_and_legacy_result_sources_bypass_cache(  # noqa: F811
    env, monkeypatch
):
    request_id, body = complete(env)
    opened = count_opens(env.queue, monkeypatch)
    first = request_get(env, request_id)
    assert first.status_code == 200
    assert request_get(env, request_id).status_code == 200
    assert len(result_opens(opened)) == 2
    assert len(terminal_cache._CACHE) == 0

    with Session(env.engine) as db, db.begin():
        db.delete(db.get(AIResult, request_id))
        db.get(AIRequest, request_id).result = first.json()["result"]
    assert operation_get(env, body["operation_id"]).json()["result"] == first.json()[
        "result"
    ]
    assert operation_get(env, body["operation_id"]).status_code == 200
    assert opened[-2:] == [request_id + ":legacy", request_id + ":legacy"]
    assert len(terminal_cache._CACHE) == 0


def test_concurrent_cache_reads_stay_bounded_and_isolated(tmp_path):
    key = tmp_path / "concurrent.key"
    key.write_bytes(os.urandom(32))
    key.chmod(0o600)
    vault = ContentVault(key)
    cache = TerminalResultCache(max_entries=4)
    items = []
    for index in range(12):
        request_id = str(uuid4())
        items.append(
            (
                index,
                request_id,
                vault.seal({"values": [index]}, request_id + ":result"),
            )
        )

    def read(item):
        index, request_id, envelope = item
        first = cache.open(vault, request_id, envelope)
        first["values"].append(-1)
        second = cache.open(vault, request_id, envelope)
        return second["values"] == [index]

    with ThreadPoolExecutor(max_workers=8) as pool:
        assert all(pool.map(read, items * 3))
    assert len(cache) <= 4
    cache.clear()


class FakeTimer:
    def __init__(self, delay, function, args=()):
        self.delay = delay
        self.function = function
        self.args = args
        self.daemon = False
        self.started = False
        self.cancelled = False

    def start(self):
        self.started = True

    def cancel(self):
        self.cancelled = True

    def fire(self):
        if not self.cancelled:
            self.function(*self.args)


class StartFailingTimer(FakeTimer):
    def start(self):
        raise RuntimeError("injected timer start failure")


def fake_timers():
    timers = []

    def factory(delay, function, args=()):
        timer = FakeTimer(delay, function, args)
        timers.append(timer)
        return timer

    return timers, factory


class WaitingLock:
    def __init__(self):
        self.lock = threading.Lock()
        self.waiting = threading.Event()

    def __enter__(self):
        self.waiting.set()
        self.lock.acquire()

    def __exit__(self, *_args):
        self.lock.release()


def test_lock_wait_expiry_uses_clock_after_lock_acquisition(tmp_path):
    key = tmp_path / "lock-wait.key"
    key.write_bytes(os.urandom(32))
    key.chmod(0o600)
    vault = ContentVault(key)
    request_id = "lock-wait"
    envelope = vault.seal({"value": "cached"}, request_id + ":result")
    opened = []
    original_open = vault.open

    def counting_open(value, aad):
        opened.append(aad)
        return original_open(value, aad)

    vault.open = counting_open
    now = [0.0]
    timers, timer_factory = fake_timers()
    cache = TerminalResultCache(
        ttl_seconds=5, clock=lambda: now[0], timer_factory=timer_factory
    )
    assert cache.open(vault, request_id, envelope) == {"value": "cached"}
    assert len(opened) == 1

    waiting_lock = WaitingLock()
    cache._lock = waiting_lock
    now[0] = 4.9
    waiting_lock.lock.acquire()
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(cache.open, vault, request_id, envelope)
        try:
            assert waiting_lock.waiting.wait(2)
            now[0] = 5.1
        finally:
            waiting_lock.lock.release()
        assert future.result() == {"value": "cached"}
    assert len(opened) == 2
    assert len(cache) == 1
    assert timers[-1].started
    cache.clear()


class TrackedPlaintext:
    def __init__(self):
        self.copies = []

    def __deepcopy__(self, _memo):
        copied = TrackedPlaintext()
        self.copies.append(weakref.ref(copied))
        return copied


def test_idle_timer_releases_cached_plaintext_without_another_open():
    now = [0.0]
    timers, timer_factory = fake_timers()
    cache = TerminalResultCache(
        ttl_seconds=5, clock=lambda: now[0], timer_factory=timer_factory
    )
    source = TrackedPlaintext()
    vault = SimpleNamespace(key=b"test-key", open=lambda *_args: source)
    cache.open(vault, "idle", {"ciphertext": "sealed"})
    stored = source.copies[0]
    assert stored() is not None
    assert timers[0].started

    now[0] = 5.1
    timers[0].fire()
    gc.collect()
    assert len(cache) == 0
    assert stored() is None


@pytest.mark.parametrize("route", ["request", "operation"])
def test_timer_start_failure_returns_result_and_next_get_decrypts(  # noqa: F811
    env, tmp_path, monkeypatch, route
):
    enable_vault(env, tmp_path)
    request_id, body = complete(env)
    get = request_get if route == "request" else operation_get
    target = request_id if route == "request" else body["operation_id"]
    expected = get(env, target)
    assert expected.status_code == 200, expected.text
    terminal_cache._CACHE.clear()

    opened = count_opens(env.queue, monkeypatch)
    cache = TerminalResultCache(timer_factory=StartFailingTimer)
    monkeypatch.setattr(terminal_cache, "_CACHE", cache)
    for _ in range(2):
        response = get(env, target)
        assert response.status_code == 200, response.text
        assert response.json() == expected.json()
        assert len(cache) == 0
    assert result_opens(opened) == [request_id + ":result"] * 2


def test_timer_start_failure_releases_cached_plaintext():
    cache = TerminalResultCache(timer_factory=StartFailingTimer)
    source = TrackedPlaintext()
    opened = []

    def open_result(*_args):
        opened.append(True)
        return source

    vault = SimpleNamespace(key=b"test-key", open=open_result)
    envelope = {"ciphertext": "sealed"}
    assert cache.open(vault, "timer-failure", envelope) is source
    stored = source.copies[0]
    gc.collect()
    assert len(cache) == 0
    assert stored() is None

    assert cache.open(vault, "timer-failure", envelope) is source
    assert len(opened) == 2
