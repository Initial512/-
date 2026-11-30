import asyncio
from collections import deque
import hmac
import os
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from threading import Barrier, BoundedSemaphore, Event, Lock
from unittest.mock import Mock
from uuid import uuid4
import anyio
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, text, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from app.config import Settings
from app.auth_schemas import CURRENT_AGREEMENTS
from app.main import create_app
from app.db import (
    Base,
    User,
    AuthSession,
    Challenge,
    AIRequest,
    AuthRate,
    SecurityAudit,
)
from app.mail import TestMailbox
from app.provider import BUNDLE

PASSWORD = "Synthetic-secret-password-123"
NEW_PASSWORD = "New-synthetic-secret-pass-456"


@pytest.fixture
def authenv(tmp_path):
    url = os.getenv("QINGSHI_AUTH_TEST_DATABASE", f"sqlite:///{tmp_path}/auth.sqlite")
    engine = create_engine(url)
    schema = None
    if url.startswith("postgresql"):
        schema = "auth_test_" + uuid4().hex
        with engine.begin() as db:
            db.execute(text("CREATE SCHEMA " + schema))
        engine.dispose()
        engine = create_engine(url, connect_args={"options": "-csearch_path=" + schema})
    Base.metadata.create_all(engine)
    mail = TestMailbox()
    now = [1800000000]
    marker = tmp_path / "dispatch-epoch"
    marker.write_text(str(uuid4()))
    cfg = Settings(
        database_url=url,
        mock_access_token="synthetic-legacy-token-unused",
        auth_pepper="synthetic-test-rate-pepper-at-least-32",
        dispatch_marker_file=str(marker),
    )
    app = create_app(cfg, mailer=mail, clock=lambda: now[0])
    # Build auth on the test schema without changing public data.
    app.state.engine.dispose()
    # Engine facade captured by handlers: set schema for every pooled connection.
    if schema:
        from sqlalchemy import event

        @event.listens_for(app.state.engine, "connect")
        def search_path(conn, record):
            with conn.cursor() as cursor:
                cursor.execute("SET search_path TO " + schema)
            conn.commit()

    client = TestClient(app)
    yield client, mail, now, app
    client.close()
    app.state.engine.dispose()
    engine.dispose()
    # Preserve isolated schema evidence on PostgreSQL; never reset shared DB.


def register(env, email=None, *, historical_verified=False, agreements=None):
    client, _, _, _ = env
    email = email or ("u" + uuid4().hex + "@example.com")
    registration = {"email": email, "password": PASSWORD}
    if agreements is not None:
        registration["agreements"] = agreements.model_dump()
    r = client.post("/v1/auth/register", json=registration)
    assert r.status_code == 201, r.text
    assert set(r.json()) == {
        "access_token",
        "refresh_token",
        "token_type",
        "expires_in",
    }
    from app.ai_admin import configure_synthetic
    from app.db import AIControl

    with Session(env[3].state.engine) as db, db.begin():
        user = db.scalar(select(User).where(User.email == email))
        user_id = user.id
        if historical_verified:
            user.email_verified_at = env[2][0]
    configure_synthetic(env[3].state.engine, user_id)
    with Session(env[3].state.engine) as db:
        unbound = db.get(AIControl, "global").dispatch_epoch is None
    if unbound:
        env[3].state.queue.authorize_empty()
    return email


def register_ai(env):
    return register(env, agreements=CURRENT_AGREEMENTS)


def login(env, email, password=PASSWORD):
    r = env[0].post(
        "/v1/auth/login",
        json={"email": email, "password": password, "device_id": "test-device"},
    )
    assert r.status_code == 200, r.text
    return r.json()


def headers(tokens):
    return {"Authorization": "Bearer " + tokens["access_token"]}


def ai(client, tokens, op=None):
    op = op or str(uuid4())
    return client.post(
        "/v1/ai/recipe-recommendations",
        json={
            "operation_id": op,
            "consent_version": "recipe-send-v2",
            "catalog_version": BUNDLE["catalog_version"],
            "question": "晚饭吃什么",
        },
        headers={**headers(tokens), "Idempotency-Key": op},
    )


def test_registration_auto_login_without_email_verification(authenv):
    client, _, _, app = authenv
    email = "auto-login@example.com"
    response = client.post(
        "/v1/auth/register",
        json={"email": email, "password": PASSWORD, "agreements": CURRENT_AGREEMENTS.model_dump()},
    )
    assert response.status_code == 201
    tokens = response.json()
    user = client.get("/v1/me", headers=headers(tokens)).json()
    assert user["status"] == "active" and user["email_verified"] is False
    from app.ai_admin import configure_synthetic

    configure_synthetic(app.state.engine, user["id"])
    app.state.queue.authorize_empty()
    assert ai(client, tokens).status_code == 202
    assert (
        client.post("/v1/auth/verify-email", json={"token": "a" * 48}).status_code
        == 404
    )
    with Session(app.state.engine) as db:
        stored = db.get(User, user["id"])
        assert stored.password_hash.startswith("$argon2id$")
        assert stored.email_verified_at is None
        assert db.scalar(select(Challenge)) is None
        session = db.scalar(select(AuthSession))
        assert session.refresh_hash != tokens["refresh_token"]
        assert session.access_hash != tokens["access_token"]


def test_duplicate_registration_and_generic_auth_failures(authenv):
    c = authenv[0]
    email = register(authenv)
    assert (
        c.post(
            "/v1/auth/register", json={"email": email, "password": NEW_PASSWORD}
        ).status_code
        == 409
    )
    for address in [email, "unknown@example.com"]:
        assert (
            c.post(
                "/v1/auth/login", json={"email": address, "password": NEW_PASSWORD}
            ).status_code
            == 401
        )
        assert c.post("/v1/auth/password/forgot", json={"email": address}).json() == {
            "status": "accepted"
        }
    login(authenv, email)


def test_rotation_replay_and_all_session_revocation(authenv):
    c = authenv[0]
    email = register(authenv)
    first, other = login(authenv, email), login(authenv, email)
    r = c.post("/v1/auth/refresh", json={"refresh_token": first["refresh_token"]})
    assert r.status_code == 200
    second = r.json()
    assert c.get("/v1/me", headers=headers(first)).status_code == 401
    assert c.get("/v1/me", headers=headers(second)).status_code == 200
    assert (
        c.post(
            "/v1/auth/refresh", json={"refresh_token": first["refresh_token"]}
        ).status_code
        == 401
    )
    assert c.get("/v1/me", headers=headers(second)).status_code == 401
    assert c.get("/v1/me", headers=headers(other)).status_code == 200
    assert c.post("/v1/auth/logout-all", headers=headers(other)).status_code == 204
    assert c.get("/v1/me", headers=headers(other)).status_code == 401


def test_logout_single_device(authenv):
    c = authenv[0]
    email = register(authenv)
    a, b = login(authenv, email), login(authenv, email)
    assert c.post("/v1/auth/logout", headers=headers(a)).status_code == 204
    assert c.get("/v1/me", headers=headers(a)).status_code == 401
    assert (
        c.post(
            "/v1/auth/refresh", json={"refresh_token": a["refresh_token"]}
        ).status_code
        == 401
    )
    assert c.get("/v1/me", headers=headers(b)).status_code == 200


def test_expiry_and_status(authenv):
    c, _, now, app = authenv
    email = register(authenv)
    tokens = login(authenv, email)
    now[0] += 601
    assert c.get("/v1/me", headers=headers(tokens)).status_code == 401
    r = c.post("/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r.status_code == 200
    tokens = r.json()
    with Session(app.state.engine) as db:
        user = db.scalar(select(User).where(User.email == email))
        user.status = "disabled"
        db.commit()
    assert c.get("/v1/me", headers=headers(tokens)).status_code == 401
    assert (
        c.post(
            "/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
        ).status_code
        == 401
    )


def test_historical_verified_reset_revokes_sessions(authenv):
    c, mail, _, _ = authenv
    email = register(authenv, historical_verified=True)
    old = login(authenv, email)
    c.post("/v1/auth/password/forgot", json={"email": email})
    token = mail.take(email, "reset")
    assert (
        c.post(
            "/v1/auth/password/reset", json={"token": token, "password": NEW_PASSWORD}
        ).status_code
        == 200
    )
    assert c.get("/v1/me", headers=headers(old)).status_code == 401
    assert (
        c.post(
            "/v1/auth/refresh", json={"refresh_token": old["refresh_token"]}
        ).status_code
        == 401
    )
    assert (
        c.post(
            "/v1/auth/password/reset", json={"token": token, "password": PASSWORD}
        ).status_code
        == 400
    )
    new = login(authenv, email, NEW_PASSWORD)
    assert c.get("/v1/me", headers=headers(new)).json()["email_verified"] is True


def test_unverified_email_cannot_reset_or_issue_challenge(authenv):
    c, _, _, app = authenv
    email = register(authenv)
    assert c.post("/v1/auth/password/forgot", json={"email": email}).status_code == 202
    assert (
        c.post(
            "/v1/auth/password/reset",
            json={"token": "x" * 48, "password": NEW_PASSWORD},
        ).status_code
        == 400
    )
    with Session(app.state.engine) as db:
        assert db.scalar(select(Challenge)) is None


def test_rate_limit(authenv):
    c = authenv[0]
    codes = [
        c.post(
            "/v1/auth/login",
            json={"email": "unknown@example.com", "password": PASSWORD},
        ).status_code
        for _ in range(9)
    ]
    assert codes[:8] == [401] * 8
    assert codes[-1] == 429


@pytest.mark.parametrize("action", ["register", "login"])
def test_email_rate_rows_are_bounded_across_windows(authenv, action, monkeypatch):
    _, _, now, app = authenv
    accounts = app.state.accounts
    monkeypatch.setattr(accounts, "verify_hash", lambda *_: False)
    body = {"password": PASSWORD}
    expected = 401
    if action == "register":
        # Reject at agreement validation, after the rate write and before account creation.
        body["agreements"] = {"terms_version": "expired", "privacy_version": "expired"}
        expected = 409

    # Measure through the HTTP handlers. No purge runs during these windows.
    counts = []
    with TestClient(app, client=("198.51.100.10", 12345)) as source:
        for window in range(10):
            for index in range(40):
                address = f"bulk-{window}-{index}@example.com"
                response = source.post(
                    f"/v1/auth/{action}", json={**body, "email": address}
                )
                assert response.status_code == expected
            response = source.post(
                f"/v1/auth/{action}", json={**body, "email": "over-budget@example.com"}
            )
            assert response.status_code == 429
            with Session(app.state.engine) as db:
                counts.append(db.scalar(select(func.count()).select_from(AuthRate)))
            now[0] += 900
    print(f"{action}: auth rate rows {counts}")
    assert counts[0] <= 41
    assert counts[-1] <= 257


def test_login_rate_is_scoped_to_source_without_revealing_account_existence(authenv):
    attacker, _, now, app = authenv
    email = register(authenv, "known@example.com")

    def bad_login(client, address, forged_source):
        response = client.post(
            "/v1/auth/login",
            json={"email": address, "password": NEW_PASSWORD},
            headers={"X-Forwarded-For": forged_source},
        )
        return (
            response.status_code,
            response.json()["error"],
            response.headers.get("Retry-After"),
        )

    for attempt in range(9):
        forged_source = f"203.0.113.{attempt + 1}"
        existing = bad_login(attacker, email, forged_source)
        missing = bad_login(attacker, "unknown@example.com", forged_source)
        assert existing == missing
        assert (existing[0], existing[1]["code"], existing[2]) == (
            (401, "auth", None) if attempt < 8 else (429, "rate_limited", "900")
        )

    with TestClient(app, client=("198.51.100.11", 12345)) as other:
        existing = bad_login(other, email, "203.0.113.1")
        assert existing == bad_login(other, "unknown@example.com", "203.0.113.2")
        assert (existing[0], existing[1]["code"]) == (401, "auth")
        now[0] += 5
        login((other,), email)


def test_cross_source_login_reopens_a_real_password_check_without_a_window_lock(
    authenv, monkeypatch
):
    first, _, now, app = authenv
    email = register(authenv, "shared-budget@example.com")
    accounts = app.state.accounts
    verified_real_hash = []
    verify = accounts.verify_hash

    def observe_verify(hashed, password):
        verified_real_hash.append(hashed != accounts.dummy)
        return verify(hashed, password)

    monkeypatch.setattr(accounts, "verify_hash", observe_verify)

    def attempt(client, address=email, password=NEW_PASSWORD):
        response = client.post(
            "/v1/auth/login", json={"email": address, "password": password}
        )
        return (
            response.status_code,
            response.json().get("error"),
            response.headers.get("Retry-After"),
        )

    with (
        TestClient(app, client=("198.51.100.11", 12345)) as second,
        TestClient(app, client=("198.51.100.12", 12345)) as third,
    ):
        expected = attempt(first)
        assert (expected[0], expected[1]["code"], expected[2]) == (401, "auth", None)
        for source in (first, second, second, first, second, first, second):
            assert attempt(source, address=f" {email.upper()} ") == expected
        assert verified_real_hash == [True] * 8

        assert attempt(third) == attempt(third, "unknown@example.com") == expected
        assert verified_real_hash[-2:] == [False, False]

        now[0] += 4
        assert attempt(second) == expected
        assert verified_real_hash[-1] is False
        now[0] += 1
        login((third,), email)
        assert verified_real_hash[-1] is True
        # The success clears the account budget while prior source counters remain.
        assert attempt(second) == expected
        assert verified_real_hash[-1] is True


def test_refresh_recovers_session_during_sustained_login_contention(
    authenv, monkeypatch
):
    first, _, now, app = authenv
    email = register(authenv, "recovery-under-contention@example.com")
    old = login(authenv, email)
    identity = first.get("/v1/me", headers=headers(old)).json()["id"]
    now[0] += old["expires_in"]
    assert first.get("/v1/me", headers=headers(old)).status_code == 401

    accounts = app.state.accounts
    real_checks = []
    verify = accounts.verify_hash

    def observe_verify(hashed, password):
        real_checks.append(hashed != accounts.dummy)
        return verify(hashed, password)

    monkeypatch.setattr(accounts, "verify_hash", observe_verify)

    def attempt(client, password):
        reply = client.post(
            "/v1/auth/login", json={"email": email, "password": password}
        )
        assert reply.status_code == 401
        assert reply.json()["error"]["code"] == "auth"
        return real_checks[-1]

    with (
        TestClient(app, client=("198.51.100.21", 12345)) as second,
        TestClient(app, client=("198.51.100.22", 12345)) as device,
    ):
        for source in (first, second) * 4:
            assert attempt(source, NEW_PASSWORD) is True

        # Fixed ordering models a failed request winning each replenished slot.
        # The clock never advances between that request and the legitimate one.
        for tick in range(3):
            now[0] += 5
            assert attempt(first, NEW_PASSWORD) is True
            assert attempt(second, NEW_PASSWORD) is False
            assert attempt(device, PASSWORD) is False

            if tick == 1:
                recovered = device.post(
                    "/v1/auth/refresh", json={"refresh_token": old["refresh_token"]}
                )
                assert recovered.status_code == 200
                assert recovered.json()["refresh_token"] != old["refresh_token"]
                me = device.get("/v1/me", headers=headers(recovered.json()))
                assert me.status_code == 200
                assert me.json()["id"] == identity
                # Refresh must not reopen password checks for ongoing guesses.
                assert attempt(second, NEW_PASSWORD) is False

    assert sum(real_checks) == 11


def test_cross_source_login_burst_is_reserved_atomically(authenv, monkeypatch):
    _, _, _, app = authenv
    email = register(authenv, "atomic-budget@example.com")
    accounts = app.state.accounts

    def attempt(source):
        with TestClient(app, client=(f"198.51.100.{source}", 12345)) as client:
            response = client.post(
                "/v1/auth/login", json={"email": email, "password": NEW_PASSWORD}
            )
            assert response.status_code == 401

    verified_real_hash = []
    monkeypatch.setattr(
        accounts,
        "verify_hash",
        lambda hashed, _: verified_real_hash.append(hashed != accounts.dummy) or False,
    )
    # Isolate the database-backed limit from the per-process semaphore.
    monkeypatch.setattr(accounts, "password_slots", BoundedSemaphore(12))
    with ThreadPoolExecutor(max_workers=12) as pool:
        list(pool.map(attempt, range(1, 13)))
    assert len(verified_real_hash) == 12
    assert sum(verified_real_hash) == 8


@pytest.mark.parametrize("existing_budget", [False, True])
def test_busy_password_slots_do_not_charge_account_budget(
    authenv, monkeypatch, existing_budget
):
    client, _, now, app = authenv
    email = register(authenv, "busy-password-slots@example.com")
    accounts = app.state.accounts
    with Session(app.state.engine) as db:
        user_id = db.scalar(select(User.id).where(User.email == email))
    pepper = accounts.cfg.auth_pepper.get_secret_value().encode()
    key = hmac.digest(pepper, f"login:account:{user_id}".encode(), "sha256").hex()

    def budget():
        with Session(app.state.engine) as db:
            row = db.get(AuthRate, key)
            return (row.window, row.count) if row is not None else None

    body = {"email": email, "password": NEW_PASSWORD}
    if existing_budget:
        assert client.post("/v1/auth/login", json=body).status_code == 401
    before = budget()
    assert before == ((now[0] // 900, now[0] + 5) if existing_budget else None)

    hasher = Mock(wraps=accounts.hasher)
    monkeypatch.setattr(accounts, "hasher", hasher)
    with ExitStack() as held:
        while accounts.password_slots.acquire(blocking=False):
            held.callback(accounts.password_slots.release)
        response = client.post("/v1/auth/login", json=body)
        assert response.status_code == 429
        hasher.verify.assert_not_called()
        assert budget() == before

    assert client.post("/v1/auth/login", json=body).status_code == 401
    assert hasher.verify.call_count == 1
    assert hasher.verify.call_args.args[0] != accounts.dummy
    assert budget() == (now[0] // 900, now[0] + (10 if existing_budget else 5))


def test_two_user_task_isolation(authenv):
    c, _, _, app = authenv
    a = login(authenv, register_ai(authenv))
    b = login(authenv, register_ai(authenv))
    op = str(uuid4())
    ra, rb = ai(c, a, op), ai(c, b, op)
    assert ra.status_code == rb.status_code == 202
    assert ra.json()["request_id"] != rb.json()["request_id"]
    assert ai(c, a, op).json() == ra.json()
    for token, id in [(a, rb.json()["request_id"]), (b, ra.json()["request_id"])]:
        for suffix in ["", "/ack", "/cancel"]:
            path = "/v1/ai/requests/" + id + suffix
            r = (
                c.get(path, headers=headers(token))
                if not suffix
                else c.post(path, headers=headers(token))
            )
            assert r.status_code == 404
    with Session(app.state.engine) as db:
        assert all(r.user_id is not None for r in db.scalars(select(AIRequest)))


def test_delete_and_retention(authenv):
    c, _, now, app = authenv
    email = register_ai(authenv)
    token = login(authenv, email)
    ai(c, token)
    r = c.request(
        "DELETE", "/v1/me", json={"password": PASSWORD}, headers=headers(token)
    )
    assert r.status_code == 202
    assert c.get("/v1/me", headers=headers(token)).status_code == 401
    with Session(app.state.engine) as db:
        assert db.scalar(select(AIRequest)).result is None
        assert db.scalar(select(User)).status == "deleting"
    now[0] += 30 * 86400 + 1
    app.state.accounts.purge()
    with Session(app.state.engine) as db:
        user = db.scalar(select(User))
        assert user.status == "deleted" and user.email is None
        assert db.scalar(select(AuthSession)) is None
        assert list(db.scalars(select(SecurityAudit)))


def test_logs_and_no_public_challenge_endpoint(authenv, caplog):
    caplog.set_level("INFO", logger="qingshi.audit")
    c, _, _, _ = authenv
    email = register(authenv)
    token = login(authenv, email)
    for secret in [
        email,
        PASSWORD,
        token["access_token"],
        token["refresh_token"],
    ]:
        assert secret not in caplog.text
    assert c.get("/v1/mock-mail").status_code == 404
    assert (
        c.get(
            "/v1/me", headers={"Authorization": "Bearer synthetic-legacy-token-unused"}
        ).status_code
        == 401
    )


def test_refresh_concurrency(authenv):
    c, _, _, app = authenv
    if app.state.engine.dialect.name != "postgresql":
        pytest.skip("row-lock concurrency must be checked on PostgreSQL")
    email = register(authenv)
    tokens = login(authenv, email)

    def refresh(_):
        with TestClient(app) as client:
            return client.post(
                "/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(refresh, range(2)))
    assert sorted(r.status_code for r in results) == [200, 401]
    winner = next(r.json() for r in results if r.status_code == 200)
    assert c.get("/v1/me", headers=headers(winner)).status_code == 401


def test_change_password_revokes_all(authenv):
    c = authenv[0]
    email = register(authenv)
    old = login(authenv, email)
    assert (
        c.post(
            "/v1/auth/password/change",
            json={"current_password": PASSWORD, "password": NEW_PASSWORD},
            headers=headers(old),
        ).status_code
        == 204
    )
    assert c.get("/v1/me", headers=headers(old)).status_code == 401
    assert (
        c.post(
            "/v1/auth/refresh", json={"refresh_token": old["refresh_token"]}
        ).status_code
        == 401
    )
    login(authenv, email, NEW_PASSWORD)


def test_absolute_refresh_expiry(authenv):
    c, _, now, _ = authenv
    email = register(authenv)
    token = login(authenv, email)
    now[0] += 30 * 86400 + 1
    assert (
        c.post(
            "/v1/auth/refresh", json={"refresh_token": token["refresh_token"]}
        ).status_code
        == 401
    )


@pytest.mark.parametrize("email", ["a..b@example.com", "valid@sub.-bad.example.com"])
def test_invalid_registration_addresses(authenv, email):
    response = authenv[0].post(
        "/v1/auth/register", json={"email": email, "password": PASSWORD}
    )
    assert response.status_code == 422


def test_simultaneous_second_registration_cannot_replace_password(authenv):
    c, _, _, app = authenv
    if app.state.engine.dialect.name != "postgresql":
        pytest.skip("run registration race on PostgreSQL")
    email = "duplicate-race@example.com"

    def register_password(password):
        return c.post("/v1/auth/register", json={"email": email, "password": password})

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(register_password, [PASSWORD, NEW_PASSWORD]))
    assert sorted(r.status_code for r in results) == [201, 409]
    expected = PASSWORD if results[0].status_code == 201 else NEW_PASSWORD
    login(authenv, email, expected)


def test_settings_failure_does_not_expose_secrets():
    sentinel = "SENSITIVE_CONFIG_PLAINTEXT_NEVER_LOG"
    with pytest.raises(ValueError) as failure:
        Settings(
            mock_access_token=sentinel, auth_pepper=sentinel, environment="production"
        )
    assert sentinel not in str(failure.value)


def test_reset_expiry_and_rate_limit(authenv):
    c, mail, now, _ = authenv
    email = register(authenv, historical_verified=True)
    assert c.post("/v1/auth/password/forgot", json={"email": email}).status_code == 202
    token = mail.take(email, "reset")
    now[0] += 1801
    assert (
        c.post(
            "/v1/auth/password/reset", json={"token": token, "password": NEW_PASSWORD}
        ).status_code
        == 400
    )
    for _ in range(8):
        c.post("/v1/auth/password/forgot", json={"email": email})
    assert c.post("/v1/auth/password/forgot", json={"email": email}).status_code == 429


def test_wrong_current_password_leaves_access_and_refresh_usable(authenv):
    client, _, _, _ = authenv
    email = register(authenv)
    tokens = login(authenv, email)
    for request in (
        lambda: client.post(
            "/v1/auth/password/change",
            json={"current_password": NEW_PASSWORD, "password": NEW_PASSWORD},
            headers=headers(tokens),
        ),
        lambda: client.request(
            "DELETE", "/v1/me", json={"password": NEW_PASSWORD}, headers=headers(tokens)
        ),
    ):
        rejected = request()
        assert rejected.status_code == 400
        assert rejected.json()["error"]["code"] == "incorrect_password"
        assert client.get("/v1/me", headers=headers(tokens)).status_code == 200
    assert (
        client.post(
            "/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
        ).status_code
        == 200
    )


def test_agreements_are_explicit_versioned_and_scoped_to_account(authenv):

    client, _, now, _ = authenv
    versions = CURRENT_AGREEMENTS.model_dump()
    old_header = headers(login(authenv, register(authenv, agreements=None)))
    assert client.get("/v1/me", headers=old_header).json()["agreements"] is None
    assert client.put("/v1/me/agreements", json=versions).status_code == 401
    outdated = {**versions, "privacy_version": "old"}
    assert (
        client.put("/v1/me/agreements", json=outdated, headers=old_header).json()[
            "error"
        ]["code"]
        == "agreement_version_changed"
    )
    response = client.put("/v1/me/agreements", json=versions, headers=old_header)
    assert response.status_code == 200
    assert response.json() == {**versions, "accepted_at": now[0]}
    now[0] += 10
    assert (
        client.put("/v1/me/agreements", json=versions, headers=old_header).json()
        == response.json()
    )
    assert (
        client.get("/v1/me", headers=old_header).json()["agreements"] == response.json()
    )

    email = "agreement-registration@example.com"
    registration = {"email": email, "password": PASSWORD, "agreements": outdated}
    assert client.post("/v1/auth/register", json=registration).status_code == 409
    created = client.post(
        "/v1/auth/register", json={**registration, "agreements": versions}
    )
    assert created.status_code == 201
    for tokens in (created.json(), login(authenv, email)):
        assert client.get("/v1/me", headers=headers(tokens)).json()["agreements"] == {
            **versions,
            "accepted_at": now[0],
        }


class _ObservedPasswordSlots:
    def __init__(self, inner):
        self._inner = inner
        self.calls = []
        self._lock = Lock()

    def acquire(self, blocking=True, timeout=None):
        with self._lock:
            self.calls.append((blocking, timeout))
        if timeout is None:
            return self._inner.acquire(blocking=blocking)
        return self._inner.acquire(blocking=blocking, timeout=timeout)

    def release(self, n=1):
        return self._inner.release(n)


class _SignalWaiterDeque(deque):
    def __init__(self, on_append):
        super().__init__()
        self._on_append = on_append

    def append(self, item):
        super().append(item)
        self._on_append(len(self))


def _track_pool_checkouts(engine):
    state = {"checked_out": 0, "checkout_events": 0, "lock": Lock()}

    def on_checkout(dbapi_conn, conn_record, conn_proxy):
        with state["lock"]:
            state["checked_out"] += 1
            state["checkout_events"] += 1

    def on_checkin(dbapi_conn, conn_record):
        with state["lock"]:
            state["checked_out"] -= 1

    event.listen(engine, "checkout", on_checkout)
    event.listen(engine, "checkin", on_checkin)

    def stop():
        event.remove(engine, "checkout", on_checkout)
        event.remove(engine, "checkin", on_checkin)

    return state, stop


def test_login_password_slot_waits_without_starving_shared_threadpool(
    authenv, monkeypatch
):
    _, _, _, app = authenv
    accounts = app.state.accounts
    emails = [register(authenv, f"slot-wait-{i}@example.com") for i in range(6)]
    business_tokens = login(authenv, emails[5])
    with Session(app.state.engine) as db:
        holder_hashes = set(
            db.scalars(select(User.password_hash).where(User.email.in_(emails[:4])))
        )

    pool_state, stop_pool = _track_pool_checkouts(app.state.engine)
    barrier = Barrier(4)
    release_one = Event()
    release_rest = Event()
    metrics_lock = Lock()
    active = 0
    max_active = 0
    verify_calls = 0

    async def scenario():
        nonlocal active, max_active, verify_calls
        limiter = anyio.to_thread.current_default_thread_limiter()
        previous_tokens = limiter.total_tokens
        limiter.total_tokens = 5
        loop = asyncio.get_running_loop()
        all_four_holding = asyncio.Event()
        fifth_waiting = asyncio.Event()
        wait_snapshot = {}

        def on_waiter_registered(_count):
            with pool_state["lock"]:
                wait_snapshot["checked_out"] = pool_state["checked_out"]
                wait_snapshot["checkout_events"] = pool_state["checkout_events"]
                wait_snapshot["pool_checkedout"] = app.state.engine.pool.checkedout()
            wait_snapshot["borrowed_tokens"] = limiter.borrowed_tokens
            fifth_waiting.set()

        monkeypatch.setattr(
            accounts, "_password_waiters", _SignalWaiterDeque(on_waiter_registered)
        )

        real_verify = accounts.verify_hash

        def gated_verify(hashed, password):
            nonlocal active, max_active, verify_calls
            with metrics_lock:
                active += 1
                max_active = max(max_active, active)
                verify_calls += 1
            try:
                if hashed in holder_hashes:
                    slot_idx = barrier.wait(timeout=5)
                    if slot_idx == 0:
                        loop.call_soon_threadsafe(all_four_holding.set)
                        assert release_one.wait(timeout=5)
                    else:
                        assert release_rest.wait(timeout=5)
                return real_verify(hashed, password)
            finally:
                with metrics_lock:
                    active -= 1

        monkeypatch.setattr(accounts, "verify_hash", gated_verify)

        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as async_client:
                holders = [
                    asyncio.create_task(
                        async_client.post(
                            "/v1/auth/login",
                            json={"email": emails[i], "password": PASSWORD},
                        )
                    )
                    for i in range(4)
                ]
                await asyncio.wait_for(all_four_holding.wait(), timeout=5)
                assert limiter.borrowed_tokens == 4
                with pool_state["lock"]:
                    assert pool_state["checked_out"] == 0
                    assert app.state.engine.pool.checkedout() == 0

                fifth = asyncio.create_task(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": emails[4], "password": PASSWORD},
                    )
                )
                await asyncio.wait_for(fifth_waiting.wait(), timeout=5)
                assert not fifth.done()
                assert limiter.borrowed_tokens == 4
                assert wait_snapshot["borrowed_tokens"] == 4
                assert wait_snapshot["checked_out"] == 0
                assert wait_snapshot["pool_checkedout"] == 0

                # Before any password slot is released, both the sync health probe
                # and a real sync business endpoint must complete while login waits.
                health = await asyncio.wait_for(
                    async_client.get("/health/live"), timeout=2
                )
                assert health.status_code == 200
                assert health.json() == {"status": "ok"}
                assert not fifth.done()

                me_business = await asyncio.wait_for(
                    async_client.get("/v1/me", headers=headers(business_tokens)),
                    timeout=2,
                )
                assert me_business.status_code == 200
                assert me_business.json()["email"] == emails[5]
                assert not fifth.done()
                assert len(accounts._password_waiters) == 1
                assert limiter.borrowed_tokens == 4

                release_one.set()
                fifth_response = await asyncio.wait_for(fifth, timeout=5)
                assert fifth_response.status_code == 200
                me_fifth = await asyncio.wait_for(
                    async_client.get("/v1/me", headers=headers(fifth_response.json())),
                    timeout=2,
                )
                assert me_fifth.status_code == 200
                assert me_fifth.json()["email"] == emails[4]

                release_rest.set()
                holder_responses = await asyncio.wait_for(
                    asyncio.gather(*holders), timeout=5
                )
                return holder_responses
        finally:
            release_one.set()
            release_rest.set()
            limiter.total_tokens = previous_tokens

    try:
        holder_responses = asyncio.run(scenario())
    finally:
        stop_pool()

    assert [r.status_code for r in holder_responses] == [200] * 4
    assert verify_calls == 5
    assert max_active == 4
    assert len(accounts._password_waiters) == 0
    assert pool_state["checked_out"] == 0


@pytest.mark.parametrize(
    ("case", "use_existing_email", "password", "expect_real_hash"),
    [
        ("wrong_password", True, NEW_PASSWORD, True),
        ("unknown_account", False, PASSWORD, False),
    ],
)
def test_login_password_slot_wait_preserves_failure_paths(
    authenv, monkeypatch, case, use_existing_email, password, expect_real_hash
):
    _, _, _, app = authenv
    accounts = app.state.accounts
    emails = [register(authenv, f"slot-fail-{case}-{i}@example.com") for i in range(5)]
    target_email = emails[4] if use_existing_email else f"missing-{case}@example.com"
    with Session(app.state.engine) as db:
        holder_hashes = set(
            db.scalars(select(User.password_hash).where(User.email.in_(emails[:4])))
        )
        target_user_id = (
            db.scalar(select(User.id).where(User.email == target_email))
            if use_existing_email
            else None
        )
        initial_sessions = (
            db.scalar(
                select(func.count())
                .select_from(AuthSession)
                .where(AuthSession.user_id == target_user_id)
            )
            if target_user_id is not None
            else 0
        )

    barrier = Barrier(4)
    release_one = Event()
    release_rest = Event()
    metrics_lock = Lock()
    active = 0
    max_active = 0
    fifth_verified_hashes = []

    async def scenario():
        nonlocal active, max_active
        loop = asyncio.get_running_loop()
        all_four_holding = asyncio.Event()
        fifth_waiting = asyncio.Event()
        monkeypatch.setattr(
            accounts,
            "_password_waiters",
            _SignalWaiterDeque(lambda _: fifth_waiting.set()),
        )

        real_verify = accounts.verify_hash

        def gated_verify(hashed, pw):
            nonlocal active, max_active
            with metrics_lock:
                active += 1
                max_active = max(max_active, active)
            try:
                if hashed in holder_hashes:
                    slot_idx = barrier.wait(timeout=5)
                    if slot_idx == 0:
                        loop.call_soon_threadsafe(all_four_holding.set)
                        assert release_one.wait(timeout=5)
                    else:
                        assert release_rest.wait(timeout=5)
                else:
                    fifth_verified_hashes.append(hashed)
                return real_verify(hashed, pw)
            finally:
                with metrics_lock:
                    active -= 1

        monkeypatch.setattr(accounts, "verify_hash", gated_verify)
        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as async_client:
                holders = [
                    asyncio.create_task(
                        async_client.post(
                            "/v1/auth/login",
                            json={"email": emails[i], "password": PASSWORD},
                        )
                    )
                    for i in range(4)
                ]
                await asyncio.wait_for(all_four_holding.wait(), timeout=5)
                fifth = asyncio.create_task(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": target_email, "password": password},
                    )
                )
                await asyncio.wait_for(fifth_waiting.wait(), timeout=5)
                release_one.set()
                fifth_response = await asyncio.wait_for(fifth, timeout=5)
                release_rest.set()
                holder_responses = await asyncio.wait_for(
                    asyncio.gather(*holders), timeout=5
                )
                return holder_responses, fifth_response
        finally:
            release_one.set()
            release_rest.set()

    holder_responses, fifth_response = asyncio.run(scenario())

    assert [r.status_code for r in holder_responses] == [200] * 4
    assert fifth_response.status_code == 401
    assert fifth_response.json()["error"]["code"] == "auth"
    assert len(fifth_verified_hashes) == 1
    assert (fifth_verified_hashes[0] != accounts.dummy) is expect_real_hash
    assert max_active == 4
    with Session(app.state.engine) as db:
        if target_user_id is not None:
            assert (
                db.scalar(
                    select(func.count())
                    .select_from(AuthSession)
                    .where(AuthSession.user_id == target_user_id)
                )
                == initial_sessions
            )
            assert (
                db.scalar(
                    select(func.count())
                    .select_from(SecurityAudit)
                    .where(
                        SecurityAudit.user_id == target_user_id,
                        SecurityAudit.event == "login_failed",
                    )
                )
                == 1
            )
        else:
            assert (
                db.scalar(
                    select(func.count())
                    .select_from(SecurityAudit)
                    .where(
                        SecurityAudit.user_id.is_(None),
                        SecurityAudit.event == "login_failed",
                    )
                )
                == 1
            )


def test_login_password_slot_wait_timeout_returns_429_without_verify_session_or_db_conn(
    authenv, monkeypatch
):
    _, _, _, app = authenv
    accounts = app.state.accounts
    assert accounts.login_password_slot_wait_seconds == 2.0
    emails = [register(authenv, f"slot-timeout-{i}@example.com") for i in range(5)]
    with Session(app.state.engine) as db:
        holder_hashes = set(
            db.scalars(select(User.password_hash).where(User.email.in_(emails[:4])))
        )
        fifth_user = db.scalar(select(User).where(User.email == emails[4]))
        fifth_user_id = fifth_user.id
        fifth_hash = fifth_user.password_hash
        initial_sessions = db.scalar(
            select(func.count())
            .select_from(AuthSession)
            .where(AuthSession.user_id == fifth_user_id)
        )
    pepper = accounts.cfg.auth_pepper.get_secret_value().encode()
    fifth_account_key = hmac.digest(
        pepper, f"login:account:{fifth_user_id}".encode(), "sha256"
    ).hex()

    pool_state, stop_pool = _track_pool_checkouts(app.state.engine)
    barrier = Barrier(4)
    release_holders = Event()
    metrics_lock = Lock()
    active = 0
    max_active = 0
    verified_hashes = []

    async def scenario():
        nonlocal active, max_active
        limiter = anyio.to_thread.current_default_thread_limiter()
        previous_tokens = limiter.total_tokens
        limiter.total_tokens = 5
        loop = asyncio.get_running_loop()
        all_four_holding = asyncio.Event()
        fifth_waiting = asyncio.Event()
        wait_snapshot = {}

        def on_waiter_registered(_count):
            with pool_state["lock"]:
                wait_snapshot["started_at"] = time.perf_counter()
                wait_snapshot["checked_out"] = pool_state["checked_out"]
                wait_snapshot["checkout_events"] = pool_state["checkout_events"]
                wait_snapshot["pool_checkedout"] = app.state.engine.pool.checkedout()
            wait_snapshot["borrowed_tokens"] = limiter.borrowed_tokens
            fifth_waiting.set()

        monkeypatch.setattr(
            accounts, "_password_waiters", _SignalWaiterDeque(on_waiter_registered)
        )

        real_verify = accounts.verify_hash

        def gated_verify(hashed, password):
            nonlocal active, max_active
            with metrics_lock:
                active += 1
                max_active = max(max_active, active)
                verified_hashes.append(hashed)
            try:
                if hashed in holder_hashes:
                    slot_idx = barrier.wait(timeout=5)
                    if slot_idx == 0:
                        loop.call_soon_threadsafe(all_four_holding.set)
                    assert release_holders.wait(timeout=10)
                return real_verify(hashed, password)
            finally:
                with metrics_lock:
                    active -= 1

        monkeypatch.setattr(accounts, "verify_hash", gated_verify)
        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as async_client:
                holders = [
                    asyncio.create_task(
                        async_client.post(
                            "/v1/auth/login",
                            json={"email": emails[i], "password": PASSWORD},
                        )
                    )
                    for i in range(4)
                ]
                await asyncio.wait_for(all_four_holding.wait(), timeout=5)
                fifth = asyncio.create_task(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": emails[4], "password": PASSWORD},
                    )
                )
                await asyncio.wait_for(fifth_waiting.wait(), timeout=5)
                assert wait_snapshot["borrowed_tokens"] == 4

                # Health probe completes before the waiting login times out.
                health = await asyncio.wait_for(
                    async_client.get("/health/live"), timeout=1
                )
                assert health.status_code == 200
                assert not fifth.done()

                fifth_response = await asyncio.wait_for(fifth, timeout=6)
                wait_elapsed = time.perf_counter() - wait_snapshot["started_at"]
                with pool_state["lock"]:
                    after_timeout = {
                        "checked_out": pool_state["checked_out"],
                        "pool_checkedout": app.state.engine.pool.checkedout(),
                        "checkout_events": pool_state["checkout_events"],
                    }

                release_holders.set()
                holder_responses = await asyncio.wait_for(
                    asyncio.gather(*holders), timeout=5
                )
                return holder_responses, fifth_response, wait_elapsed, wait_snapshot, after_timeout
        finally:
            release_holders.set()
            limiter.total_tokens = previous_tokens

    try:
        (
            holder_responses,
            fifth_response,
            wait_elapsed,
            wait_snapshot,
            after_timeout,
        ) = asyncio.run(scenario())
    finally:
        stop_pool()

    assert [r.status_code for r in holder_responses] == [200] * 4
    assert fifth_response.status_code == 429
    assert fifth_response.headers["Retry-After"] == "900"
    assert fifth_response.json()["error"] == {
        "code": "rate_limited",
        "message": "rate_limited",
        "retryable": False,
        "delivery": "not_sent",
    }
    assert 1.8 <= wait_elapsed < 3.5
    assert wait_snapshot["checked_out"] == 0
    assert wait_snapshot["pool_checkedout"] == 0
    assert after_timeout["checked_out"] == 0
    assert after_timeout["pool_checkedout"] == 0
    assert after_timeout["checkout_events"] == wait_snapshot["checkout_events"]
    assert len(accounts._password_waiters) == 0
    assert fifth_hash not in verified_hashes
    assert len(verified_hashes) == 4
    assert max_active == 4
    with Session(app.state.engine) as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(AuthSession)
                .where(AuthSession.user_id == fifth_user_id)
            )
            == initial_sessions
        )
        assert db.get(AuthRate, fifth_account_key) is None


def test_login_password_slot_releases_on_exception_and_cancellation(
    authenv, monkeypatch
):
    client, _, _, app = authenv
    accounts = app.state.accounts
    cancelled_email = register(authenv, "slot-cancelled@example.com")
    queued_email = register(authenv, "slot-queued-after-cancel@example.com")
    exception_email = register(authenv, "slot-exception@example.com")
    with Session(app.state.engine) as db:
        cancelled_user_id = db.scalar(
            select(User.id).where(User.email == cancelled_email)
        )
        cancelled_initial_sessions = db.scalar(
            select(func.count())
            .select_from(AuthSession)
            .where(AuthSession.user_id == cancelled_user_id)
        )

    async def cancel_while_waiting():
        first_waiting = asyncio.Event()
        second_waiting = asyncio.Event()

        def on_waiter_registered(count):
            if count == 1:
                first_waiting.set()
            elif count >= 2:
                second_waiting.set()

        monkeypatch.setattr(
            accounts, "_password_waiters", _SignalWaiterDeque(on_waiter_registered)
        )
        transport = httpx.ASGITransport(app=app)
        with ExitStack() as held:
            for _ in range(4):
                assert accounts.password_slots.acquire(blocking=False)
                held.callback(accounts.password_slots.release)
            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as async_client:
                first_task = asyncio.create_task(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": cancelled_email, "password": PASSWORD},
                    )
                )
                await asyncio.wait_for(first_waiting.wait(), timeout=5)
                second_task = asyncio.create_task(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": queued_email, "password": PASSWORD},
                    )
                )
                await asyncio.wait_for(second_waiting.wait(), timeout=5)
                assert len(accounts._password_waiters) == 2

                first_task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await first_task
                assert len(accounts._password_waiters) == 1

                # Releasing one slot must wake the surviving queued login.
                held.pop_all().close()
                for _ in range(3):
                    assert accounts.password_slots.acquire(blocking=False)
                    held.callback(accounts.password_slots.release)
                second_response = await asyncio.wait_for(second_task, timeout=5)
                assert second_response.status_code == 200
                me = await async_client.get(
                    "/v1/me", headers=headers(second_response.json())
                )
                assert me.status_code == 200
                assert me.json()["email"] == queued_email

    asyncio.run(cancel_while_waiting())
    assert len(accounts._password_waiters) == 0
    with Session(app.state.engine) as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(AuthSession)
                .where(AuthSession.user_id == cancelled_user_id)
            )
            == cancelled_initial_sessions
        )

    raw_client = TestClient(app, raise_server_exceptions=False)
    try:
        with ExitStack() as held:
            for _ in range(3):
                assert accounts.password_slots.acquire(blocking=False)
                held.callback(accounts.password_slots.release)

            real_verify = accounts.verify_hash

            def boom_verify(*_):
                raise RuntimeError("synthetic verify crash")

            monkeypatch.setattr(accounts, "verify_hash", boom_verify)
            crashed = raw_client.post(
                "/v1/auth/login", json={"email": exception_email, "password": PASSWORD}
            )
            assert crashed.status_code == 500

            monkeypatch.setattr(accounts, "verify_hash", real_verify)
            recovered = client.post(
                "/v1/auth/login", json={"email": exception_email, "password": PASSWORD}
            )
            assert recovered.status_code == 200
            assert (
                client.get("/v1/me", headers=headers(recovered.json())).status_code
                == 200
            )

            real_reserve = accounts.reserve_login_check

            def boom_db(*_):
                raise OperationalError("SELECT 1", {}, RuntimeError("db error"))

            monkeypatch.setattr(accounts, "reserve_login_check", boom_db)
            db_failed = client.post(
                "/v1/auth/login", json={"email": exception_email, "password": PASSWORD}
            )
            assert db_failed.status_code == 503

            monkeypatch.setattr(accounts, "reserve_login_check", real_reserve)
            recovered_after_db = client.post(
                "/v1/auth/login", json={"email": exception_email, "password": PASSWORD}
            )
            assert recovered_after_db.status_code == 200
            assert (
                client.get(
                    "/v1/me", headers=headers(recovered_after_db.json())
                ).status_code
                == 200
            )
    finally:
        raw_client.close()

    assert len(accounts._password_waiters) == 0
    with ExitStack() as full:
        for _ in range(4):
            assert accounts.password_slots.acquire(blocking=False)
            full.callback(accounts.password_slots.release)
        assert not accounts.password_slots.acquire(blocking=False)


def test_non_login_password_slot_callers_remain_non_blocking_and_share_slots(
    authenv, monkeypatch
):
    client, mail, _, app = authenv
    accounts = app.state.accounts
    email = register(authenv, "non-login-slot@example.com", historical_verified=True)
    tokens = login(authenv, email)
    assert (
        client.post("/v1/auth/password/forgot", json={"email": email}).status_code
        == 202
    )
    reset_token = mail.take(email, "reset")

    observed_slots = _ObservedPasswordSlots(accounts.password_slots)
    monkeypatch.setattr(accounts, "password_slots", observed_slots)

    with ExitStack() as held:
        while accounts.password_slots._inner.acquire(blocking=False):
            held.callback(accounts.password_slots._inner.release)

        responses = [
            client.post(
                "/v1/auth/register",
                json={"email": "blocked-register@example.com", "password": PASSWORD},
            ),
            client.post(
                "/v1/auth/password/reset",
                json={"token": reset_token, "password": NEW_PASSWORD},
            ),
            client.post(
                "/v1/auth/password/change",
                json={"current_password": PASSWORD, "password": NEW_PASSWORD},
                headers=headers(tokens),
            ),
            client.request(
                "DELETE",
                "/v1/me",
                json={"password": PASSWORD},
                headers=headers(tokens),
            ),
        ]

    for response in responses:
        assert response.status_code == 429
        assert response.json()["error"]["code"] == "rate_limited"
        assert response.headers["Retry-After"] == "900"
    assert observed_slots.calls == [(False, None)] * 4

    # Verify a non-login endpoint releasing a shared slot wakes a waiting login.
    async def shared_slot_handoff():
        loop = asyncio.get_running_loop()
        register_in_hash = asyncio.Event()
        release_register = Event()
        login_waiting = asyncio.Event()
        monkeypatch.setattr(
            accounts,
            "_password_waiters",
            _SignalWaiterDeque(lambda _: login_waiting.set()),
        )
        real_hash = accounts.hasher.hash

        def gated_hash(pw):
            loop.call_soon_threadsafe(register_in_hash.set)
            assert release_register.wait(timeout=5)
            return real_hash(pw)

        wrapped_hasher = Mock(wraps=accounts.hasher)
        wrapped_hasher.hash.side_effect = gated_hash
        monkeypatch.setattr(accounts, "hasher", wrapped_hasher)
        transport = httpx.ASGITransport(app=app)
        try:
            with ExitStack() as held:
                for _ in range(3):
                    assert accounts.password_slots.acquire(blocking=False)
                    held.callback(accounts.password_slots.release)
                async with httpx.AsyncClient(
                    transport=transport, base_url="http://testserver"
                ) as async_client:
                    reg_task = asyncio.create_task(
                        async_client.post(
                            "/v1/auth/register",
                            json={
                                "email": "shared-slot-reg@example.com",
                                "password": PASSWORD,
                            },
                        )
                    )
                    await asyncio.wait_for(register_in_hash.wait(), timeout=5)
                    login_task = asyncio.create_task(
                        async_client.post(
                            "/v1/auth/login",
                            json={"email": email, "password": PASSWORD},
                        )
                    )
                    await asyncio.wait_for(login_waiting.wait(), timeout=5)
                    assert not login_task.done()

                    release_register.set()
                    reg_resp, login_resp = await asyncio.wait_for(
                        asyncio.gather(reg_task, login_task), timeout=5
                    )
                    assert reg_resp.status_code == 201
                    assert login_resp.status_code == 200
        finally:
            release_register.set()

    asyncio.run(shared_slot_handoff())


def test_login_cancel_during_verify_holds_slot_until_worker_exits(
    authenv, monkeypatch
):
    _, _, _, app = authenv
    accounts = app.state.accounts
    emails = [register(authenv, f"slot-cancel-verify-{i}@example.com") for i in range(5)]
    with Session(app.state.engine) as db:
        hash_to_idx = {
            db.scalar(select(User.password_hash).where(User.email == em)): i
            for i, em in enumerate(emails)
        }
        cancelled_user_id = db.scalar(select(User.id).where(User.email == emails[0]))
        cancelled_initial_sessions = db.scalar(
            select(func.count())
            .select_from(AuthSession)
            .where(AuthSession.user_id == cancelled_user_id)
        )

    barrier = Barrier(4)
    release_events = [Event() for _ in range(4)]
    metrics_lock = Lock()
    active = 0
    max_active = 0
    events = []

    async def scenario():
        nonlocal active, max_active
        limiter = anyio.to_thread.current_default_thread_limiter()
        previous_tokens = limiter.total_tokens
        limiter.total_tokens = 6
        loop = asyncio.get_running_loop()
        all_four_in_verify = asyncio.Event()
        fifth_waiting = asyncio.Event()

        def on_waiter_registered(_count):
            with metrics_lock:
                events.append("fifth_waiting")
            fifth_waiting.set()

        monkeypatch.setattr(
            accounts, "_password_waiters", _SignalWaiterDeque(on_waiter_registered)
        )

        real_verify = accounts.verify_hash

        def gated_verify(hashed, password):
            nonlocal active, max_active
            idx = hash_to_idx[hashed]
            with metrics_lock:
                active += 1
                max_active = max(max_active, active)
                events.append(f"verify_enter_{idx}")
            try:
                if idx < 4:
                    slot_idx = barrier.wait(timeout=5)
                    if slot_idx == 0:
                        loop.call_soon_threadsafe(all_four_in_verify.set)
                    assert release_events[idx].wait(timeout=5)
                return real_verify(hashed, password)
            finally:
                with metrics_lock:
                    active -= 1
                    events.append(f"verify_exit_{idx}")

        monkeypatch.setattr(accounts, "verify_hash", gated_verify)
        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as async_client:
                holders = [
                    asyncio.create_task(
                        async_client.post(
                            "/v1/auth/login",
                            json={"email": emails[i], "password": PASSWORD},
                        )
                    )
                    for i in range(4)
                ]
                await asyncio.wait_for(all_four_in_verify.wait(), timeout=5)
                with metrics_lock:
                    assert active == 4
                    assert max_active == 4
                    events.append("cancel_holder_0")

                holders[0].cancel()
                with pytest.raises(asyncio.CancelledError):
                    await asyncio.wait_for(holders[0], timeout=2)

                # Holder 0's worker thread is still running inside verify_hash.
                with metrics_lock:
                    assert active == 4
                    assert "verify_exit_0" not in events

                fifth = asyncio.create_task(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": emails[4], "password": PASSWORD},
                    )
                )
                await asyncio.wait_for(fifth_waiting.wait(), timeout=5)
                assert not fifth.done()
                assert len(accounts._password_waiters) == 1
                with metrics_lock:
                    assert active == 4
                    assert max_active == 4
                    assert "verify_enter_4" not in events

                # Release only the cancelled request's old worker thread while the
                # other 3 holders stay blocked.
                release_events[0].set()
                fifth_response = await asyncio.wait_for(fifth, timeout=5)
                assert fifth_response.status_code == 200
                me_fifth = await asyncio.wait_for(
                    async_client.get("/v1/me", headers=headers(fifth_response.json())),
                    timeout=2,
                )
                assert me_fifth.status_code == 200
                assert me_fifth.json()["email"] == emails[4]

                for ev in release_events[1:]:
                    ev.set()
                holder_responses = await asyncio.wait_for(
                    asyncio.gather(*holders[1:]), timeout=5
                )
                return holder_responses
        finally:
            for ev in release_events:
                ev.set()
            limiter.total_tokens = previous_tokens

    holder_responses = asyncio.run(scenario())
    assert [r.status_code for r in holder_responses] == [200] * 3
    assert max_active == 4
    assert (
        events.index("cancel_holder_0")
        < events.index("verify_exit_0")
        < events.index("verify_enter_4")
    )
    assert len(accounts._password_waiters) == 0
    with ExitStack() as full:
        for _ in range(4):
            assert accounts.password_slots.acquire(blocking=False)
            full.callback(accounts.password_slots.release)
        assert not accounts.password_slots.acquire(blocking=False)
    with Session(app.state.engine) as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(AuthSession)
                .where(AuthSession.user_id == cancelled_user_id)
            )
            == cancelled_initial_sessions
        )


def test_login_cancel_after_slot_acquired_before_worker_starts_releases_once(
    authenv, monkeypatch
):
    from app import auth as auth_module

    _, _, _, app = authenv
    accounts = app.state.accounts
    cancelled_email = register(authenv, "slot-cancel-prestart@example.com")
    next_email = register(authenv, "slot-after-prestart-cancel@example.com")
    with Session(app.state.engine) as db:
        cancelled_user_id = db.scalar(
            select(User.id).where(User.email == cancelled_email)
        )
        cancelled_initial_sessions = db.scalar(
            select(func.count())
            .select_from(AuthSession)
            .where(AuthSession.user_id == cancelled_user_id)
        )

    verify_calls = []
    real_verify = accounts.verify_hash

    def observe_verify(hashed, password):
        verify_calls.append(hashed)
        return real_verify(hashed, password)

    monkeypatch.setattr(accounts, "verify_hash", observe_verify)

    async def scenario():
        real_run_in_threadpool = auth_module.run_in_threadpool
        slot_acquired_before_worker = asyncio.Event()
        captured_worker = []

        async def intercept_threadpool(func, *args, **kwargs):
            if getattr(func, "__name__", None) == "run_with_slot":
                captured_worker.append(func)
                slot_acquired_before_worker.set()
                await asyncio.Event().wait()
            return await real_run_in_threadpool(func, *args, **kwargs)

        transport = httpx.ASGITransport(app=app)
        with ExitStack() as held:
            for _ in range(3):
                assert accounts.password_slots.acquire(blocking=False)
                held.callback(accounts.password_slots.release)

            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as async_client:
                monkeypatch.setattr(
                    auth_module, "run_in_threadpool", intercept_threadpool
                )
                task = asyncio.create_task(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": cancelled_email, "password": PASSWORD},
                    )
                )
                await asyncio.wait_for(slot_acquired_before_worker.wait(), timeout=5)
                # All 4 slots are occupied before cancellation.
                assert not accounts.password_slots.acquire(blocking=False)

                task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await asyncio.wait_for(task, timeout=2)
                assert verify_calls == []

                # Even if the scheduled worker runs after cancellation, it must skip
                # verification and must not release the BoundedSemaphore a second time.
                assert len(captured_worker) == 1
                assert captured_worker[0]() is None
                assert verify_calls == []

                monkeypatch.setattr(
                    auth_module, "run_in_threadpool", real_run_in_threadpool
                )
                # While the other 3 slots remain held, the next legitimate login enters
                # using the single recovered slot.
                recovered = await asyncio.wait_for(
                    async_client.post(
                        "/v1/auth/login",
                        json={"email": next_email, "password": PASSWORD},
                    ),
                    timeout=5,
                )
                assert recovered.status_code == 200
                me = await asyncio.wait_for(
                    async_client.get("/v1/me", headers=headers(recovered.json())),
                    timeout=2,
                )
                assert me.status_code == 200
                assert me.json()["email"] == next_email

    asyncio.run(scenario())
    assert len(verify_calls) == 1
    assert len(accounts._password_waiters) == 0
    with ExitStack() as full:
        for _ in range(4):
            assert accounts.password_slots.acquire(blocking=False)
            full.callback(accounts.password_slots.release)
        assert not accounts.password_slots.acquire(blocking=False)
    with Session(app.state.engine) as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(AuthSession)
                .where(AuthSession.user_id == cancelled_user_id)
            )
            == cancelled_initial_sessions
        )
