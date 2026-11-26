import hashlib
import json
import logging
import secrets
from threading import BoundedSemaphore
from uuid import UUID, uuid4
from fastapi import FastAPI, Request, Depends, Header
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException
from starlette.requests import ClientDisconnect
from app.config import Settings
from app.db import AIRequest, User
from app.auth import Auth, Fault
from app.mail import MockMailer, FileTestMailbox
from app.provider import BUNDLE, MockProvider
from app.schemas import Recognition, Recipe, Status, Error
from app.queue import Queue
from app.recipes import recipe_routes
from app.health_sync import HealthSync
from app.meal_photos import PHOTO_REQUEST_BYTES

logger = logging.getLogger("qingshi.audit")


class BodyLimitExceeded(HTTPException):
    def __init__(self):
        super().__init__(413, "payload_too_large")


def error(request, status, code):
    return JSONResponse(
        status_code=status,
        content={
            "request_id": request.state.trace,
            "error": {
                "code": code,
                "message": code,
                "retryable": False,
                "delivery": "not_sent",
            },
        },
    )


class RequestLimits:
    def __init__(self, app, max_body_bytes, photo_upload_concurrency):
        self.app = app
        self.max_body_bytes = max_body_bytes
        self.photo_upload_slots = BoundedSemaphore(photo_upload_concurrency)
        self.photo_storage_slots = BoundedSemaphore(photo_upload_concurrency)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        state = scope.setdefault("state", {})
        trace = state["trace"] = str(uuid4())
        state["body_complete"] = False
        size, disconnected, oversized = 0, False, False
        photo_storage = scope["path"].startswith("/v1/sync/photos/")
        max_body_bytes = (
            min(self.max_body_bytes, PHOTO_REQUEST_BYTES)
            if photo_storage
            else self.max_body_bytes
        )

        async def counted_receive():
            nonlocal size, disconnected, oversized
            message = await receive()
            if message["type"] == "http.request":
                size += len(message.get("body", b""))
                state["body_complete"] = not message.get("more_body", False)
                if size > max_body_bytes:
                    oversized = True
                    raise BodyLimitExceeded()
            elif message["type"] == "http.disconnect" and not state["body_complete"]:
                disconnected = True
            return message

        async def send_response(message):
            if disconnected:
                return
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = trace
                if scope["path"].startswith(
                    ("/health/", "/v1/auth/", "/v1/me", "/v1/ai/", "/v1/sync/")
                ):
                    headers["Cache-Control"] = "no-store"
                logger.info(
                    json.dumps(
                        {
                            "event": "http",
                            "request_id": trace,
                            "status": message["status"],
                        }
                    )
                )
            await send(message)

        replaced = False

        async def traced_send(message):
            nonlocal replaced
            if replaced:
                return
            if message["type"] == "http.response.start":
                # Framework responses outside API routes (e.g. docs and redirects)
                # can leave the body unread. The inner app has started its
                # response, so replace it here if the remaining input is too big.
                try:
                    while (
                        not state["body_complete"]
                        and not disconnected
                        and not oversized
                    ):
                        await counted_receive()
                except BodyLimitExceeded:
                    replaced = True
                    await error(Request(scope), 413, "payload_too_large")(
                        scope, receive, send_response
                    )
                    return
            await send_response(message)

        lengths = [
            value for name, value in scope["headers"] if name == b"content-length"
        ]
        if len(lengths) == 1 and lengths[0].isdigit():
            value = lengths[0].lstrip(b"0")
            limit = str(max_body_bytes).encode("ascii")
            oversized = (len(value), value) > (len(limit), limit)
        slots = None
        if scope["method"] == "POST":
            if photo_storage:
                slots = self.photo_storage_slots
            elif scope["path"] == "/v1/ai/recognitions":
                slots = self.photo_upload_slots
        if slots is not None and not slots.acquire(blocking=False):
            await error(Request(scope), 429, "rate_limited")(
                scope, receive, send_response
            )
            return
        try:
            try:
                if oversized:
                    raise BodyLimitExceeded()
                await self.app(scope, counted_receive, traced_send)
            except BodyLimitExceeded:
                await error(Request(scope), 413, "payload_too_large")(
                    scope, receive, send_response
                )
            except ClientDisconnect:
                if not disconnected:
                    raise
        finally:
            if slots is not None:
                slots.release()


async def ensure_body_limit(request: Request):
    # FastAPI already consumes typed request bodies before resolving dependencies.
    # Drain bodyless routes before their handlers can mutate state.
    if not request.state.body_complete:
        await request.body()


def create_app(settings=None, provider=None, mailer=None, clock=None):
    cfg = settings or Settings()
    engine = create_engine(
        cfg.database_url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 3}
        if cfg.database_url.startswith("postgresql")
        else {},
    )
    app = FastAPI(
        title="轻食记 M1 offline contract",
        version="0.1.0",
        dependencies=[Depends(ensure_body_limit)],
    )
    app.add_middleware(
        RequestLimits,
        max_body_bytes=cfg.max_body_bytes,
        photo_upload_concurrency=cfg.photo_upload_concurrency,
    )
    app.include_router(recipe_routes(cfg.recipe_catalog_dir))
    app.state.engine = engine
    provider = provider or MockProvider()
    bearer = HTTPBearer(auto_error=False)
    accounts = Auth(
        engine,
        cfg,
        mailer or (FileTestMailbox() if cfg.mock_mail_capture else MockMailer()),
        clock,
    )
    gateway = Queue(engine, cfg, clock)
    accounts.ai_queue = gateway
    app.state.queue = gateway
    accounts.install(app)
    app.state.accounts = accounts
    app.state.health_sync = HealthSync(engine, cfg, clock)
    app.state.health_sync.install(app, accounts.principal, accounts.locked_active_user)

    def auth(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
        if cfg.auth_mode == "account":
            user, _ = accounts.current(credentials)
            return "user:" + user.id
        if not credentials or not secrets.compare_digest(
            credentials.credentials, cfg.mock_access_token.get_secret_value()
        ):
            raise Fault(401, "auth")
        return "m1-local-principal"

    @app.exception_handler(Fault)
    async def fault(request, exc):
        response = error(request, exc.status, exc.code)
        if exc.status == 429:
            retry_after = (
                3600
                if exc.code == "budget_exhausted"
                else 900
                if request.url.path.startswith(("/v1/auth/", "/v1/me"))
                else 60
            )
            response.headers["Retry-After"] = str(retry_after)
        return response

    @app.exception_handler(RequestValidationError)
    async def validation(request, exc):
        return error(request, 422, "invalid_params")

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        code = exc.detail if isinstance(exc, BodyLimitExceeded) else "bad_request"
        return error(request, exc.status_code, code)

    @app.exception_handler(SQLAlchemyError)
    async def db_error(request, exc):
        return error(request, 503, "server")

    @app.get("/health/live")
    def live():
        return {"status": "ok"}

    @app.get("/health/ready")
    def ready():
        with engine.connect() as conn:
            conn.execute(text("SELECT id FROM ai_requests LIMIT 0"))
            conn.execute(text("SELECT id FROM users LIMIT 0"))
            conn.execute(text("SELECT request_id FROM ai_attempts LIMIT 0"))
        return {"status": "ok"}

    def view(row):
        return {
            "request_id": row.id,
            "state": row.state,
            "prompt_version": row.prompt_version,
            "delivery": "sent" if row.state == "succeeded" else "not_sent",
            "result": row.result,
            "acked": row.acked,
        }

    def create(body, kind, request, owner):
        if cfg.auth_mode == "account":
            return gateway.enqueue(
                body, kind, owner[5:], request.headers.get("Idempotency-Key")
            )
        if request.headers.get("Idempotency-Key") != str(body.operation_id):
            raise Fault(409, "idempotency_conflict")
        if kind == "recipe" and body.catalog_version != BUNDLE["catalog_version"]:
            raise Fault(422, "invalid_params")
        version = BUNDLE[
            "food_prompt_version" if kind == "recognition" else "recipe_prompt_version"
        ]
        digest = hashlib.sha256(
            (
                kind
                + version
                + json.dumps(body.model_dump(mode="json"), sort_keys=True)
            ).encode()
        ).hexdigest()
        with Session(engine) as db:
            uid = owner[5:] if owner.startswith("user:") else None
            if uid:
                user = db.scalar(select(User).where(User.id == uid).with_for_update())
                if not user or user.status != "active":
                    raise Fault(403, "auth")
            row = db.scalar(
                select(AIRequest).where(
                    AIRequest.owner == owner,
                    AIRequest.operation_id == str(body.operation_id),
                )
            )
            if row is None:
                row = AIRequest(
                    id=str(uuid4()),
                    owner=owner,
                    user_id=uid,
                    operation_id=str(body.operation_id),
                    payload_hash=digest,
                    kind=kind,
                    prompt_version=version,
                    state="succeeded",
                    result=None,
                    acked=False,
                )
                db.add(row)
                try:
                    # Claim the unique operation before executing even the mock provider.
                    db.flush()
                    row.result = provider.complete(kind)
                    db.commit()
                except IntegrityError:
                    db.rollback()
                    row = db.scalar(
                        select(AIRequest).where(
                            AIRequest.owner == owner,
                            AIRequest.operation_id == str(body.operation_id),
                        )
                    )
                    if row is None:
                        raise Fault(503, "server") from None
            if row.payload_hash != digest:
                raise Fault(409, "idempotency_conflict")
            return view(row)

    responses = {
        code: {"model": Error} for code in (401, 403, 404, 409, 410, 413, 422, 429, 503)
    }

    @app.post(
        "/v1/ai/recognitions",
        status_code=202,
        response_model=Status,
        responses=responses,
    )
    def recognition(
        body: Recognition,
        request: Request,
        owner=Depends(auth),
        idempotency_key: str = Header(alias="Idempotency-Key"),
    ):
        return create(body, "recognition", request, owner)

    @app.post(
        "/v1/ai/recipe-recommendations",
        status_code=202,
        response_model=Status,
        responses=responses,
    )
    def recipe(
        body: Recipe,
        request: Request,
        owner=Depends(auth),
        idempotency_key: str = Header(alias="Idempotency-Key"),
    ):
        return create(body, "recipe", request, owner)

    def access(id, owner, action=None):
        if cfg.auth_mode == "account":
            return gateway.access(str(id), owner[5:], action)
        with Session(engine) as db:
            row = db.scalar(
                select(AIRequest)
                .where(AIRequest.id == str(id), AIRequest.owner == owner)
                .with_for_update()
            )
            if row is None:
                raise Fault(404, "not_found")
            if action == "ack":
                if row.state != "succeeded":
                    raise Fault(409, "invalid_state")
                row.acked = True
            if action == "cancel" and row.state == "queued":
                row.state = "cancelled"
            db.commit()
            return view(row)

    @app.get("/v1/ai/requests/{id}", response_model=Status, responses=responses)
    def get(id: UUID, owner=Depends(auth)):
        return access(id, owner)

    @app.get("/v1/ai/operations/{id}", response_model=Status, responses=responses)
    def get_operation(id: UUID, owner=Depends(auth)):
        if cfg.auth_mode != "account":
            raise Fault(404, "not_found")
        return gateway.access_operation(str(id), owner[5:])

    @app.post("/v1/ai/requests/{id}/cancel", response_model=Status, responses=responses)
    def cancel(id: UUID, owner=Depends(auth)):
        return access(id, owner, "cancel")

    @app.post("/v1/ai/requests/{id}/ack", response_model=Status, responses=responses)
    def ack(id: UUID, owner=Depends(auth)):
        return access(id, owner, "ack")

    return app
