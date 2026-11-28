import os
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text, select
from sqlalchemy.orm import Session
from app.config import Settings
from app.auth_schemas import CURRENT_AGREEMENTS
from app.main import create_app
from app.db import Base, User, AuthSession, Challenge, AIRequest, SecurityAudit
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
