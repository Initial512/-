"""Recipe chain on an isolated, internal-only PostgreSQL (no route to DeepSeek).
PHASE=mock: FakeProvider end-to-end. PHASE=offline: deepseek mode wiring with
api.deepseek.com -> 127.0.0.1 so the single permitted send fails to connect."""
import json, os, socket, sys, time, uuid
sys.path.insert(0, "/app/tests")
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.config import Settings
from app.main import create_app
from app.provider import BUNDLE
from app.worker import Worker
from app.gateway_provider import FakeProvider
from app import send_limits, budget_policy
from app.db import AIAttempt, AIRequest

PHASE = os.environ["PHASE"]
cfg = Settings()
app = create_app(cfg); c = TestClient(app); q = app.state.queue

def user():
    email = "recipe-" + uuid.uuid4().hex[:8] + "@example.com"; pw = uuid.uuid4().hex + "Aa1!"
    assert c.post("/v1/auth/register", json={"email": email, "password": pw}).status_code == 201
    tok = c.post("/v1/auth/login", json={"email": email, "password": pw, "device_id": "x"}).json()
    H = {"Authorization": "Bearer " + tok["access_token"]}
    return H, c.get("/v1/me", headers=H).json()["id"]

def recipe(H, op=None, q_="今晚想吃清淡一点的高蛋白晚餐"):
    op = op or str(uuid.uuid4())
    return op, c.post("/v1/ai/recipe-recommendations", json={"operation_id": op, "consent_version": "recipe-send-v2",
        "catalog_version": BUNDLE["catalog_version"], "question": q_}, headers=H | {"Idempotency-Key": op})

def code(r):
    try: return r.json().get("error", {}).get("code") or r.json().get("state")
    except Exception: return None

def attempts(rid):
    with Session(q.engine) as db:
        return db.scalar(select(func.count()).select_from(AIAttempt).where(AIAttempt.request_id == rid))

if PHASE == "mock":
    assert cfg.provider == "mock"
    H, uid = user(); H2, uid2 = user()
    op, r = recipe(H); print("mock create:", r.status_code, code(r)); rid = r.json()["request_id"]
    _, rr = recipe(H, op); print("same op replay -> same request:", rr.json()["request_id"] == rid, rr.status_code)
    w = Worker(q, FakeProvider())
    for _ in range(5):
        if not w.run_one(): break
    st = c.get("/v1/ai/requests/" + rid, headers=H).json()
    print("after worker:", st["state"], st.get("delivery"), st.get("error_code"), "result keys:", sorted((st.get("result") or {}).keys()) if isinstance(st.get("result"), dict) else type(st.get("result")).__name__)
    print("attempts:", attempts(rid))
    print("other user cannot read:", c.get("/v1/ai/requests/" + rid, headers=H2).status_code)
    _, rr = recipe(H, op); print("replay after success:", rr.json()["request_id"] == rid, code(rr), "attempts still", attempts(rid))
    print("unauthenticated:", c.post("/v1/ai/recipe-recommendations", json={}).status_code)
else:
    assert cfg.provider == "deepseek" and socket.gethostbyname("api.deepseek.com") == "127.0.0.1"
    from app.real_vision_provider import RealVisionProvider
    pol = cfg.real_ai_policy_file
    def policy(kinds):
        d = json.load(open(pol)); d["kinds"] = kinds
        tmp = pol + ".tmp"; open(tmp, "w").write(json.dumps(d)); os.chmod(tmp, 0o600); os.replace(tmp, pol)
    H, uid = user(); now = int(time.time()); month, day = budget_policy.periods(now)
    budget_policy.grant_budget(q.engine, operation_id=str(uuid.uuid4()), scope="user", period=day, amount_nanos=2_200_000_000, reviewer="rehearsal", reason="user_topup", review_ref="rehearsal:recipe", user_id=uid, now=now)
    policy(["recognition"]); _, r = recipe(H); print("policy kinds=[recognition]:", r.status_code, code(r))
    policy(["recipe"]); _, r = recipe(H); print("kinds=[recipe], no recipe send grant:", r.status_code, code(r))
    send_limits.grant_sends(q.engine, operation_id=str(uuid.uuid4()), kind="recipe", sends=1, reviewer="rehearsal", reason="probe", review_ref="rehearsal:recipe", user_id=uid, now=now)
    s0 = budget_policy.status(q.engine, now)
    op, r = recipe(H); print("1 recipe send granted:", r.status_code, code(r)); rid = r.json()["request_id"]
    s1 = budget_policy.status(q.engine, now); print("global reserved after create (nanos):", s1["global"]["reserved"] - s0["global"]["reserved"])
    _, r2 = recipe(H); print("2nd recipe while 1st pending:", r2.status_code, code(r2))
    w = Worker(q, RealVisionProvider(cfg))
    for _ in range(5):
        if w.run_one(): break
    st = c.get("/v1/ai/requests/" + rid, headers=H).json(); print("after worker (connect refused):", st["state"], st.get("delivery"), st.get("error_code"))
    print("attempts:", attempts(rid), "send counters:", send_limits.status(q.engine))
    _, rr = recipe(H, op); print("replay same op:", rr.json().get("request_id") == rid, code(rr), "attempts still", attempts(rid))
    _, r3 = recipe(H); print("3rd recipe after send consumed:", r3.status_code, code(r3))
    print("worker again sends nothing:", Worker(q, RealVisionProvider(cfg)).run_one())
    s = budget_policy.status(q.engine, int(time.time())); print("global:", s["global"], "unknown:", s["unknown_reservations"], "dispatch:", s["dispatch_enabled"], s["reason"])
