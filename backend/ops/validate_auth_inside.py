"""Private container HTTP checks; never print credentials or challenge plaintext."""

import json
import secrets
import sys
from pathlib import Path
from uuid import uuid4
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from app.provider import BUNDLE

BASE = "http://127.0.0.1:8000"
STATE = Path("/tmp/qingshi-auth-validation.json")


def check(ok, label):
    if not ok:
        raise AssertionError(label)
    print(json.dumps({"check": label, "passed": True}), flush=True)


def call(path, body=None, token=None, method=None, key=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if key:
        headers["Idempotency-Key"] = key
    req = Request(
        BASE + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers=headers,
        method=method,
    )
    try:
        response = urlopen(req, timeout=12)
    except HTTPError as exc:
        response = exc
    raw = response.read()
    return response.status, json.loads(raw) if raw else None


def mail(email, purpose):
    rows = [
        json.loads(p.read_text()) for p in Path("/tmp/qingshi-test-mail").glob("*.json")
    ]
    return next(
        row["token"]
        for row in rows
        if row["email"] == email and row["purpose"] == purpose
    )


phase = sys.argv[1]
if phase in ("restart", "outage"):
    saved = json.loads(STATE.read_text())
    expected = 503 if phase == "outage" else 200
    check(call("/health/live")[0] == 200, "live during " + phase)
    check(call("/health/ready")[0] == expected, "ready during " + phase)
    check(
        call("/v1/me", token=saved["access"])[0] == expected,
        "session persisted or DB safely rejected during " + phase,
    )
    check(
        call("/v1/ai/requests/" + saved["id"], token=saved["access"])[0] == expected,
        "task persisted or DB safely rejected during " + phase,
    )
    if phase == "restart":
        code, refreshed = call("/v1/auth/refresh", {"refresh_token": saved["refresh"]})
        check(code == 200, "refresh survives container/PG restart")
        saved["access"], saved["refresh"] = (
            refreshed["access_token"],
            refreshed["refresh_token"],
        )
        saved["secrets"].extend([refreshed["access_token"], refreshed["refresh_token"]])
        STATE.write_text(json.dumps(saved))
    sys.exit(0)

password = secrets.token_urlsafe(24)
users = []
for _ in range(2):
    email = "test-" + uuid4().hex + "@example.com"
    code, accepted = call("/v1/auth/register", {"email": email, "password": password})
    check(
        code == 202 and accepted == {"status": "accepted"},
        "register has no secret response",
    )
    code, pending = call("/v1/auth/login", {"email": email, "password": password})
    check(code == 200, "pending account login")
    op = str(uuid4())
    body = {
        "operation_id": op,
        "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"],
        "question": "test",
    }
    check(
        call("/v1/ai/recipe-recommendations", body, pending["access_token"], key=op)[0]
        == 403,
        "unverified email cannot call AI",
    )
    check(
        call("/v1/auth/verify-email", {"token": mail(email, "verify")})[0] == 200,
        "private mock email verification",
    )
    users.append(pending)

op = str(uuid4())
body = {
    "operation_id": op,
    "consent_version": "recipe-send-v2",
    "catalog_version": BUNDLE["catalog_version"],
    "question": "auth-isolation-test",
}
ra = call("/v1/ai/recipe-recommendations", body, users[0]["access_token"], key=op)
rb = call("/v1/ai/recipe-recommendations", body, users[1]["access_token"], key=op)
check(
    ra[0] == rb[0] == 202 and ra[1]["request_id"] != rb[1]["request_id"],
    "same operation key isolated by account",
)
check(
    call("/v1/ai/requests/" + ra[1]["request_id"], token=users[1]["access_token"])[0]
    == 404,
    "cross-account HTTP access rejected",
)
check(
    call("/v1/ai/recipe-recommendations", body, users[0]["access_token"], key=op)[1]
    == ra[1],
    "account operation replay stable",
)
# Model a lost refresh response: server commits, client retries the old token.
check(
    call("/v1/auth/refresh", {"refresh_token": users[0]["refresh_token"]})[0] == 200,
    "refresh committed before simulated response loss",
)
check(
    call("/v1/auth/refresh", {"refresh_token": users[0]["refresh_token"]})[0] == 401,
    "lost response retry revokes family; requires new login",
)
# Use the unaffected second account for restart checks.
saved = {
    "access": users[1]["access_token"],
    "refresh": users[1]["refresh_token"],
    "id": rb[1]["request_id"],
    "secrets": [password]
    + [
        value
        for user in users
        for key, value in user.items()
        if key in ("access_token", "refresh_token")
    ],
}
STATE.touch(mode=0o600)
STATE.write_text(json.dumps(saved))
check(call("/v1/mock-mail")[0] == 404, "no public mail retrieval endpoint")
check(call("/v1/me", token="not-a-valid-token")[0] == 401, "invalid access rejected")
