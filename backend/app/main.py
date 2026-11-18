import hashlib
import json
import logging
import secrets
from uuid import UUID, uuid4
from fastapi import FastAPI, Request, Depends, Header
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException
from app.config import Settings
from app.db import AIRequest, User
from app.auth import Auth, Fault
from app.mail import MockMailer, FileTestMailbox
from app.provider import BUNDLE, MockProvider
from app.schemas import Recognition, Recipe, Status, Error
from app.queue import Queue
from app.recipes import recipe_routes

logger = logging.getLogger("qingshi.audit")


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
    app = FastAPI(title="轻食记 M1 offline contract", version="0.1.0")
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

    def auth(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
        if cfg.auth_mode == "account":
            user, _ = accounts.current(credentials)
            return "user:" + user.id
        if not credentials or not secrets.compare_digest(
            credentials.credentials, cfg.mock_access_token.get_secret_value()
        ):
            raise Fault(401, "auth")
        return "m1-local-principal"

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

    @app.middleware("http")
    async def limits(request, call_next):
        request.state.trace = str(uuid4())
        size = 0
        chunks = []
        async for chunk in request.stream():
            size += len(chunk)
            if size > cfg.max_body_bytes:
                return error(request, 413, "payload_too_large")
            chunks.append(chunk)
        request._body = b"".join(chunks)
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.trace
        # Allowlist only: never log URL, headers, body, validation input or exceptions.
        logger.info(
            json.dumps(
                {
                    "event": "http",
                    "request_id": request.state.trace,
                    "status": response.status_code,
                }
            )
        )
        return response

    @app.exception_handler(Fault)
    async def fault(request, exc):
        response = error(request, exc.status, exc.code)
        if exc.status == 429:
            response.headers["Retry-After"] = "900"
        return response

    @app.exception_handler(RequestValidationError)
    async def validation(request, exc):
        return error(request, 422, "invalid_params")

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        return error(request, exc.status_code, "bad_request")

    @app.exception_handler(SQLAlchemyError)
    async def db_error(request, exc):
        return error(request, 503, "server")

    @app.get("/health/live")
    def live():
        return {"status": "ok", "provider": cfg.provider}

    @app.get("/health/ready")
    def ready():
        with engine.connect() as conn:
            conn.execute(text("SELECT id FROM ai_requests LIMIT 0"))
            conn.execute(text("SELECT id FROM users LIMIT 0"))
            conn.execute(text("SELECT request_id FROM ai_attempts LIMIT 0"))
        return {"status": "ready", "provider": cfg.provider}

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
