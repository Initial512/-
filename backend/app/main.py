import asyncio
from collections import Counter
from contextlib import asynccontextmanager
import hashlib
import json
import logging
import re
import secrets
from threading import Lock
from uuid import UUID, uuid4
from fastapi import FastAPI, Request, Depends, Header, Query, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import create_engine, make_url, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.pool import QueuePool
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.requests import ClientDisconnect
from app.config import Settings
from app.db import AIRequest
from app.auth import Auth, Fault
from app.mail import MockMailer, FileTestMailbox
from app.provider import BUNDLE, MockProvider, prompt_version
from app.schemas import Recognition, Recipe, Status, Error, decode_jpeg
from app.queue import Queue, request_fingerprint
from app.pg_notifications import RECOGNITION_DONE, listen
from app.recognition_read import RecognitionQueuePool, install_dialect_initialization
from app.recognition_wait import MAX_WAIT_MS, RecognitionWait
from app.readiness import Readiness
from app.recipes import recipe_routes
from app.health_sync import HealthSync
from app.meal_photos import PHOTO_REQUEST_BYTES
from app.observability import configure_logging

logger = logging.getLogger("qingshi.audit")


class BodyRejected(HTTPException):
    def __init__(self, status=413, code="payload_too_large"):
        super().__init__(status, code)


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


HEAVY_ROUTES = {
    "/v1/ai/recipe-recommendations": "recipe",
    "/v1/ai/recognitions": "vision",
    "/v1/sync/bootstrap": "snapshot",
    "/v1/sync/photos/upload": "photo",
    "/v1/sync/photos/download": "photo",
    "/v1/sync/photos/verify": "photo",
}


class RequestLimits:
    def __init__(
        self,
        app,
        max_body_bytes,
        photo_upload_concurrency,
        authenticate,
        body_timeout=20,
        limit_account_recipes=False,
        peer_limit=8,
        preauth_limit=8,
    ):
        self.app = app
        self.max_body_bytes = max_body_bytes
        self.heavy_limit = photo_upload_concurrency
        self.authenticate = authenticate
        self.body_timeout = body_timeout
        self.limit_account_recipes = limit_account_recipes
        self.peer_limit = peer_limit
        self.preauth_limit = preauth_limit
        self.active = Counter()
        self.lock = Lock()

    def admit(self, *buckets):
        with self.lock:
            if any(self.active[key] >= limit for key, limit in buckets):
                return False
            for key, _ in buckets:
                self.active[key] += 1
            return True

    def leave(self, *buckets):
        with self.lock:
            for key, _ in buckets:
                self.active[key] -= 1
                if not self.active[key]:
                    del self.active[key]

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        state = scope.setdefault("state", {})
        trace = state["trace"] = str(uuid4())
        state["body_complete"] = False
        size, disconnected, oversized = 0, False, False
        rejected_body = None
        peer = (scope.get("client") or ("unknown", 0))[0]
        peer_bucket = (("peer", peer), self.peer_limit)
        peer_admitted = False
        loop = asyncio.get_running_loop()
        started = loop.time()
        deadline = started + self.body_timeout
        path = scope["path"]
        photo_storage = path.startswith("/v1/sync/photos/")
        max_body_bytes = (
            min(self.max_body_bytes, PHOTO_REQUEST_BYTES)
            if photo_storage
            else self.max_body_bytes
        )

        def release_peer():
            nonlocal peer_admitted
            if peer_admitted:
                self.leave(peer_bucket)
                peer_admitted = False

        async def counted_receive():
            nonlocal size, disconnected, rejected_body, peer_admitted
            if rejected_body:
                raise rejected_body
            if state["body_complete"] or disconnected:
                # A later disconnect watch is outside the body deadline and quota.
                return await receive()
            if not peer_admitted:
                peer_admitted = self.admit(peer_bucket)
                if not peer_admitted and declared_body:
                    rejected_body = BodyRejected(429, "rate_limited")
                    raise rejected_body
            try:
                # Buffered events can be delivered without yielding to the loop.
                now = loop.time()
                if now >= deadline:
                    raise TimeoutError
                # At capacity, only buffered events can confirm an empty body.
                async with asyncio.timeout_at(deadline if peer_admitted else now):
                    message = await receive()
            except TimeoutError:
                rejected_body = (
                    BodyRejected(408, "request_timeout")
                    if peer_admitted
                    else BodyRejected(429, "rate_limited")
                )
                release_peer()
                raise rejected_body from None
            except BaseException:
                release_peer()
                raise
            if message["type"] == "http.request":
                chunk_size = len(message.get("body", b""))
                size += chunk_size
                state["body_complete"] = not message.get("more_body", False)
                # An undeclared empty body may arrive as several empty ASGI events.
                if not peer_admitted and chunk_size:
                    rejected_body = BodyRejected(429, "rate_limited")
                elif size > max_body_bytes:
                    rejected_body = BodyRejected()
            elif message["type"] == "http.disconnect":
                disconnected = True
            if state["body_complete"] or disconnected or rejected_body:
                release_peer()
            if rejected_body:
                raise rejected_body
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
                route_obj = scope.get("route")
                route = getattr(route_obj, "path", None)
                if route is None and (
                    path in HEAVY_ROUTES
                    or path
                    in {
                        "/health/live",
                        "/health/ready",
                        "/v1/sync/push",
                        "/v1/sync/pull",
                    }
                ):
                    route = path
                duration_ms = round(
                    (asyncio.get_running_loop().time() - started) * 1000, 1
                )
                logger.info(
                    json.dumps(
                        {
                            "event": "http",
                            "request_id": trace,
                            "method": scope["method"],
                            "route": route,
                            "status": message["status"],
                            "duration_ms": duration_ms,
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
                        and not rejected_body
                    ):
                        await counted_receive()
                except BodyRejected:
                    pass
                if rejected_body:
                    replaced = True
                    await reject(rejected_body.status_code, rejected_body.detail)
                    return
            await send_response(message)

        async def reject(status, code):
            response = error(Request(scope), status, code)
            if status == 429:
                response.headers["Retry-After"] = "5"
            await response(scope, receive, send_response)

        lengths = [
            value for name, value in scope["headers"] if name == b"content-length"
        ]
        if len(lengths) == 1 and lengths[0].isdigit():
            value = lengths[0].lstrip(b"0")
            limit = str(max_body_bytes).encode("ascii")
            oversized = (len(value), value) > (len(limit), limit)
        if oversized:
            await reject(413, "payload_too_large")
            return
        declared_body = any(value.lstrip(b"0") for value in lengths) or any(
            name == b"transfer-encoding" for name, _ in scope["headers"]
        )
        heavy_buckets = ()
        try:
            group = HEAVY_ROUTES.get(path) if scope["method"] == "POST" else None
            if scope["method"] == "POST" and re.fullmatch(
                r"/v1/ai/requests/[0-9a-fA-F-]{36}/cancel", path
            ):
                group = "cancel"
            # Legacy mock recipes keep their existing route-level authentication.
            if group and (group != "recipe" or self.limit_account_recipes):
                header = Headers(scope=scope).get("authorization", "")
                scheme, _, value = header.partition(" ")
                if scheme.lower() != "bearer" or not value or len(value) > 256:
                    await reject(401, "auth")
                    return
                preauth = (("preauth", 0), self.preauth_limit)
                if not self.admit(preauth):
                    await reject(429, "rate_limited")
                    return
                try:
                    owner, principal = await run_in_threadpool(
                        self.authenticate,
                        group,
                        HTTPAuthorizationCredentials(scheme=scheme, credentials=value),
                    )
                except Fault as exc:
                    await reject(exc.status, exc.code)
                    return
                except SQLAlchemyError:
                    await reject(503, "server")
                    return
                finally:
                    self.leave(preauth)
                state["resource_principal"] = principal
                state["resource_owner"] = owner
                # Recipes use the verified account bucket without a route-wide cap.
                buckets = (
                    [] if group == "recipe" else [((group, None), self.heavy_limit)]
                )
                if principal is not None:
                    buckets.append(((group, owner), 1))
                if not self.admit(*buckets):
                    await reject(429, "rate_limited")
                    return
                heavy_buckets = buckets
            await self.app(scope, counted_receive, traced_send)
        except BodyRejected as exc:
            if not replaced:
                await reject(exc.status_code, exc.detail)
        except ClientDisconnect:
            if not disconnected:
                raise
        finally:
            release_peer()
            self.leave(*heavy_buckets)


async def ensure_body_limit(request: Request):
    # FastAPI already consumes typed request bodies before resolving dependencies.
    # Drain bodyless routes before their handlers can mutate state.
    if not request.state.body_complete:
        await request.body()


def create_app(settings=None, provider=None, mailer=None, clock=None):
    configure_logging()
    cfg = settings or Settings()
    if cfg.environment == "production" and cfg.service_role != "api":
        raise ValueError("API requires the api service role")
    url = make_url(cfg.database_url)
    # In-memory SQLite gets a single-connection pool that takes no size settings.
    uses_queue_pool = issubclass(url.get_dialect().get_pool_class(url), QueuePool)
    cancellable_checkout = uses_queue_pool and cfg.auth_mode == "account"
    sizing = {}
    if uses_queue_pool:
        sizing = {"pool_size": cfg.db_pool_size, "max_overflow": cfg.db_max_overflow}
    if cancellable_checkout:
        sizing["poolclass"] = RecognitionQueuePool
    engine = create_engine(
        cfg.database_url,
        **sizing,
        _initialize=not cancellable_checkout,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 3}
        if cfg.database_url.startswith("postgresql")
        else {},
    )
    if cancellable_checkout:
        install_dialect_initialization(engine)
    recognition_wait = RecognitionWait(engine)

    @asynccontextmanager
    async def lifespan(_app):
        with listen(engine, RECOGNITION_DONE, recognition_wait.wake):
            yield

    app = FastAPI(
        title="轻食记 M1 offline contract",
        version="0.4.2",
        docs_url=None if cfg.environment == "production" else "/docs",
        redoc_url=None if cfg.environment == "production" else "/redoc",
        openapi_url=None if cfg.environment == "production" else "/openapi.json",
        dependencies=[Depends(ensure_body_limit)],
        lifespan=lifespan,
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
    gateway = Queue(engine, cfg, clock, recognition_committed=recognition_wait.wake)
    accounts.ai_queue = gateway
    app.state.queue = gateway
    app.state.accounts = accounts
    app.state.health_sync = HealthSync(
        engine, cfg, clock, locked_active_user=accounts.locked_active_user
    )
    accounts.install(app, app.state.health_sync.ensure_account_consent)
    app.state.health_sync.install(app, accounts.principal)

    def authenticate(group, credentials):
        if cfg.auth_mode == "account" or group not in {"vision", "cancel", "recipe"}:
            principal = accounts.current(credentials)
            return "user:" + principal[0].id, principal
        if (
            not credentials
            or credentials.scheme.lower() != "bearer"
            or not secrets.compare_digest(
                credentials.credentials,
                cfg.mock_access_token.get_secret_value()
                if cfg.mock_access_token
                else "",
            )
        ):
            raise Fault(401, "auth")
        return "m1-local-principal", None

    app.add_middleware(
        RequestLimits,
        max_body_bytes=cfg.max_body_bytes,
        photo_upload_concurrency=cfg.photo_upload_concurrency,
        authenticate=authenticate,
        body_timeout=cfg.request_body_timeout_seconds,
        limit_account_recipes=cfg.auth_mode == "account",
        peer_limit=cfg.peer_body_concurrency,
        preauth_limit=cfg.preauth_concurrency,
    )

    def auth(
        request: Request,
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    ):
        owner = getattr(request.state, "resource_owner", None)
        return owner if owner is not None else authenticate("vision", credentials)[0]

    def write_auth(
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    ):
        # The session may change while reading the body after admission.
        return authenticate("vision", credentials)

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
        code = exc.detail if isinstance(exc, BodyRejected) else "bad_request"
        return error(request, exc.status_code, code)

    @app.exception_handler(SQLAlchemyError)
    async def db_error(request, exc):
        return error(request, 503, "server")

    @app.get("/health/live")
    def live():
        return {"status": "ok"}

    app.state.readiness = Readiness(engine, cfg, app.state.health_sync)

    @app.get("/health/ready")
    def ready():
        app.state.readiness.check()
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

    def create(body, kind, request, authenticated, image=None):
        owner, principal = authenticated
        if cfg.auth_mode == "account":
            user, session = principal
            return gateway.enqueue(
                body,
                kind,
                user.id,
                request.headers.get("Idempotency-Key"),
                image,
                session_id=session.id,
            )
        if request.headers.get("Idempotency-Key") != str(body.operation_id):
            raise Fault(409, "idempotency_conflict")
        if kind == "recipe" and body.catalog_version != BUNDLE["catalog_version"]:
            raise Fault(422, "invalid_params")
        version = prompt_version(kind)
        payload = body.model_dump(mode="json")
        digest = request_fingerprint(kind, version, payload)
        with Session(engine) as db:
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
            if kind == row.kind == "recognition" and row.prompt_version != version:
                digest = request_fingerprint(kind, row.prompt_version, payload)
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
        authenticated=Depends(write_auth),
        idempotency_key: str = Header(alias="Idempotency-Key"),
    ):
        try:
            raw = decode_jpeg(body.image.base64)
            # The client-supplied digest is verified here, never trusted.
            if hashlib.sha256(raw).hexdigest() != body.image.sha256:
                raise ValueError("invalid JPEG or hash")
        except ValueError:
            raise Fault(422, "invalid_params") from None
        return create(body, "recognition", request, authenticated, raw)

    @app.post(
        "/v1/ai/recipe-recommendations",
        status_code=202,
        response_model=Status,
        responses=responses,
    )
    def recipe(
        body: Recipe,
        request: Request,
        authenticated=Depends(write_auth),
        idempotency_key: str = Header(alias="Idempotency-Key"),
    ):
        return create(body, "recipe", request, authenticated)

    def access(id, owner, principal=None, *, action=None):
        if cfg.auth_mode == "account":
            if action is None:
                return gateway.access(str(id), owner[5:])
            user, session = principal
            return gateway.access(str(id), user.id, action, session_id=session.id)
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

    @app.get(
        "/v1/ai/operations/{id}",
        response_model=Status,
        responses=responses | {504: {"model": Error}},
    )
    async def get_operation(
        id: UUID,
        request: Request,
        wait_ms: int = Query(0, ge=0, le=MAX_WAIT_MS),
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    ):
        operation_id = str(id)
        if not wait_ms or cfg.auth_mode != "account":
            owner = await run_in_threadpool(auth, request, credentials)
            if cfg.auth_mode != "account":
                raise Fault(404, "not_found")
            return await run_in_threadpool(
                gateway.access_operation, operation_id, owner[5:]
            )
        if credentials is None:
            raise Fault(401, "auth")
        result = await recognition_wait.read(
            request,
            operation_id,
            wait_ms,
            lambda connection: accounts.current(credentials, connection=connection)[
                0
            ].id,
            lambda user_id, connection: gateway.access_operation(
                operation_id, user_id, recognition_only=True, connection=connection
            ),
        )
        if result is None:
            return Response(status_code=499)
        return result

    @app.post("/v1/ai/requests/{id}/cancel", response_model=Status, responses=responses)
    def cancel(id: UUID, authenticated=Depends(write_auth)):
        return access(id, *authenticated, action="cancel")

    @app.post("/v1/ai/requests/{id}/ack", response_model=Status, responses=responses)
    def ack(id: UUID, authenticated=Depends(write_auth)):
        return access(id, *authenticated, action="ack")

    return app
