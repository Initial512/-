"""Runs inside the isolated API container; stdlib HTTP and installed SQLAlchemy only."""

import base64
import hashlib
import io
from PIL import Image
import concurrent.futures
import json
import os
import sys
import uuid
import urllib.request
import urllib.error
from pathlib import Path
from sqlalchemy import create_engine, select, func, inspect
from sqlalchemy.orm import Session
from app.db import AIRequest
from app.provider import BUNDLE

BASE = "http://127.0.0.1:8000"
TOKEN = os.environ["MOCK_ACCESS_TOKEN"]
engine = create_engine(os.environ["DATABASE_URL"])
state = Path("/tmp/m11-state.json")


def http(path, body=None, key=None, method=None, authenticated=True):
    headers = {"Content-Type": "application/json"}
    if authenticated:
        headers["Authorization"] = "Bearer " + TOKEN
    if key:
        headers["Idempotency-Key"] = key
    request = urllib.request.Request(
        BASE + path,
        headers=headers,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
    )
    try:
        response = urllib.request.urlopen(request, timeout=15)
    except urllib.error.HTTPError as exc:
        response = exc
    return response.status, json.loads(response.read())


def check(condition, label):
    if not condition:
        raise AssertionError(label)
    print(json.dumps({"check": label, "passed": True}), flush=True)


phase = sys.argv[1]
if phase == "outage":
    check(http("/health/live")[0] == 200, "live during outage")
    check(http("/health/ready")[0] == 503, "ready rejects DB outage")
    check(
        http("/v1/ai/requests/" + str(uuid.uuid4()))[0] == 503, "API rejects DB outage"
    )

    op = str(uuid.uuid4())
    check(
        http(
            "/v1/ai/recipe-recommendations",
            {
                "operation_id": op,
                "consent_version": "recipe-send-v2",
                "catalog_version": BUNDLE["catalog_version"],
                "question": "test",
            },
            op,
        )[0]
        == 503,
        "creation rejects DB outage",
    )
    sys.exit(0)

check(http("/health/ready")[0] == 200, "database ready")
if phase == "restart":
    saved = json.loads(state.read_text())
    check(
        http("/v1/ai/requests/" + saved["request_id"])[1] == saved,
        "API and DB restart persistence",
    )
    sys.exit(0)

op = str(uuid.uuid4())
body = {
    "operation_id": op,
    "consent_version": "recipe-send-v2",
    "catalog_version": BUNDLE["catalog_version"],
    "question": "M11 synthetic prompt sentinel",
}
path = "/v1/ai/recipe-recommendations"
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
    results = list(pool.map(lambda _: http(path, body, op), range(24)))
check(all(code == 202 for code, _ in results), "24 concurrent POST responses")
ids = {result["request_id"] for _, result in results}
check(len(ids) == 1, "one request ID across concurrent requests")
result = results[0][1]
id = result["request_id"]
check(http(path, body, op)[1] == result, "sequential replay")
check(http(path, {**body, "question": "different"}, op)[0] == 409, "payload conflict")
with Session(engine) as db:
    count = db.scalar(
        select(func.count()).select_from(AIRequest).where(AIRequest.operation_id == op)
    )
    check(count == 1, "PostgreSQL exactly one logical row")
    other = str(uuid.uuid4())
    queued = str(uuid.uuid4())
    for rid, owner in [(other, "other-test-owner"), (queued, "m1-local-principal")]:
        db.add(
            AIRequest(
                id=rid,
                owner=owner,
                operation_id=str(uuid.uuid4()),
                payload_hash="0" * 64,
                kind="recognition",
                state="queued",
                prompt_version="food-portion-v8",
                acked=False,
            )
        )
    db.commit()
    try:
        db.add(
            AIRequest(
                id=str(uuid.uuid4()),
                owner="rollback-test",
                operation_id=str(uuid.uuid4()),
                payload_hash="0" * 64,
                kind="recognition",
                state="queued",
                prompt_version="food-portion-v8",
            )
        )
        db.flush()
    finally:
        db.rollback()
    check(
        db.scalar(
            select(func.count())
            .select_from(AIRequest)
            .where(AIRequest.owner == "rollback-test")
        )
        == 0,
        "transaction rollback",
    )
check(
    any(
        c["column_names"] == ["owner", "operation_id"]
        for c in inspect(engine).get_unique_constraints("ai_requests")
    ),
    "PostgreSQL unique constraint",
)
check(http("/v1/ai/requests/" + other)[0] == 404, "foreign owner inaccessible")
for _ in range(10):
    check(http("/v1/ai/requests/" + id)[1] == result, "GET unchanged")
check(
    http("/v1/ai/requests/" + queued + "/ack", {}, method="POST")[0] == 409,
    "queued ACK rejected",
)
for _ in range(2):
    check(
        http("/v1/ai/requests/" + queued + "/cancel", {}, method="POST")[1]["state"]
        == "cancelled",
        "queued cancel idempotent",
    )
check(
    http("/v1/ai/requests/" + id + "/cancel", {}, method="POST")[1]["state"]
    == "succeeded",
    "completed cancel preserves result",
)
for _ in range(2):
    saved = http("/v1/ai/requests/" + id + "/ack", {}, method="POST")[1]
    check(saved["acked"], "ACK idempotent")
state.write_text(json.dumps(saved))
check(http(path, body, op, authenticated=False)[0] == 401, "authentication required")
check(
    http(path, {**body, "question": "x" * (7 * 1024 * 1024)}, op)[0] == 413,
    "body size limit",
)
print(
    json.dumps({"operation_id": op, "request_id": id, "concurrency": 24, "rows": count})
)

# Validate the photo endpoint against the same real PostgreSQL instance.
image_buffer = io.BytesIO()
Image.new("RGB", (2, 2)).save(image_buffer, "JPEG")
raw = image_buffer.getvalue()
photo_op = str(uuid.uuid4())
photo_body = {
    "operation_id": photo_op,
    "consent_version": "cost-notice-v1",
    "image": {
        "mime": "image/jpeg",
        "base64": base64.b64encode(raw).decode(),
        "sha256": hashlib.sha256(raw).hexdigest(),
    },
}
code, photo_result = http("/v1/ai/recognitions", photo_body, photo_op)
check(
    code == 202 and photo_result["state"] == "succeeded",
    "photo recognition via PostgreSQL",
)
check(
    json.loads(photo_result["result"]["content"])["food_items"] == [],
    "photo mock result schema",
)
check(
    http("/v1/ai/recognitions", photo_body, photo_op)[1] == photo_result,
    "photo replay unchanged",
)
