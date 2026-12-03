import asyncio
from collections import deque
import hashlib
import hmac
import secrets
import time
from contextlib import contextmanager
from threading import BoundedSemaphore, Lock
from uuid import uuid4
from argon2 import PasswordHasher, Type
from argon2.exceptions import VerificationError, InvalidHashError
from fastapi import APIRouter, Depends, Header, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import case, func, select, update, delete, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from app.db import (
    AccountAgreement,
    User,
    AuthSession,
    Challenge,
    SecurityAudit,
    AuthRate,
)
from app.auth_schemas import (
    AgreementReceipt,
    AgreementVersions,
    CURRENT_AGREEMENTS,
    LEGACY_AGREEMENTS,
    Message,
    Deletion,
    ChangePassword,
    Login,
    Registration,
    Email,
    Reset,
    Refresh,
    Me,
    Tokens,
    Password,
)
from app.sync_schemas import HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION


LOGIN_ACCOUNT_BURST = 8
LOGIN_ACCOUNT_REFILL_SECONDS = 5
LOGIN_PASSWORD_SLOT_WAIT_SECONDS = 2.0


class Fault(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


class _NotifyingBoundedSemaphore(BoundedSemaphore):
    def __init__(self, value=1, on_release=None):
        super().__init__(value)
        self._on_release = on_release

    def release(self, n=1):
        super().release(n)
        if self._on_release is not None:
            self._on_release(n)


class Auth:
    def __init__(self, engine, cfg, mailer, clock=None):
        self.engine, self.cfg, self.mailer = engine, cfg, mailer
        self.clock = clock or time.time
        self.hasher = PasswordHasher(
            time_cost=2, memory_cost=19456, parallelism=1, type=Type.ID
        )
        self.dummy = self.hasher.hash(secrets.token_urlsafe(32))
        self._password_wait_lock = Lock()
        self._password_waiters = deque()
        self.password_slots = _NotifyingBoundedSemaphore(
            4, on_release=self._notify_password_waiters
        )
        self.login_password_slot_wait_seconds = LOGIN_PASSWORD_SLOT_WAIT_SECONDS
        self.bearer = HTTPBearer(auto_error=False)

    def now(self):
        return int(self.clock())

    def digest(self, value):
        return hashlib.sha256(value.encode()).hexdigest()

    def audit(self, db, uid, event):
        db.add(
            SecurityAudit(
                id=str(uuid4()), user_id=uid, event=event, created_at=self.now()
            )
        )

    def auth_rate_insert(self):
        insert = (
            pg_insert if self.engine.dialect.name == "postgresql" else sqlite_insert
        )
        return insert(AuthRate)

    def rate(self, request, action, subject=""):
        # Use the ASGI peer, including any address resolved by the server's
        # trusted-proxy middleware. Never read client-supplied forwarding headers.
        peer = request.client.host if request.client else "unknown"
        pepper = self.cfg.auth_pepper.get_secret_value().encode()
        if action in ("register", "login"):
            # Fixed 256-bucket namespace per action and peer. Arbitrary emails
            # cannot grow it, and a full bucket affects only this source.
            bucket = hmac.digest(
                pepper, f"{action}:bucket:{peer}:{subject}".encode(), "sha256"
            )[0]
            subject_key = f"{action}:ip-subject:{peer}:{bucket}"
        else:
            subject_key = f"{action}:subject:{subject}"
        limits = [(f"{action}:ip:{peer}", 40), (subject_key, 8)]
        window = self.now() // 900
        with Session(self.engine) as db:
            for raw, limit in limits:
                key = hmac.new(pepper, raw.encode(), hashlib.sha256).hexdigest()
                stmt = self.auth_rate_insert().values(key=key, window=window, count=1)

                stmt = stmt.on_conflict_do_update(
                    index_elements=["key"],
                    set_={
                        "window": window,
                        "count": case(
                            (AuthRate.window == window, AuthRate.count + 1), else_=1
                        ),
                    },
                ).returning(AuthRate.count)
                count = db.scalar(stmt)
                if count > limit:
                    db.commit()
                    raise Fault(429, "rate_limited")
            db.commit()

    def reserve_login_check(self, db, key):
        # Account keys use count as the next theoretical arrival time in seconds.
        # Keep window in 15-minute units so normal auth-rate retention still applies.
        now = self.now()
        refill = LOGIN_ACCOUNT_REFILL_SECONDS
        window = now // 900
        stmt = self.auth_rate_insert().values(
            key=key, window=window, count=now + refill
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=[AuthRate.key],
            set_={
                "window": window,
                "count": case((AuthRate.count < now, now), else_=AuthRate.count)
                + refill,
            },
            where=AuthRate.count <= now + (LOGIN_ACCOUNT_BURST - 1) * refill,
        ).returning(AuthRate.key)
        return db.scalar(stmt) is not None

    def _wake_password_waiter(self, fut):
        if not fut.done():
            fut.set_result(None)
        else:
            self._notify_password_waiters(1)

    def _notify_password_waiters(self, count=1):
        for _ in range(count):
            with self._password_wait_lock:
                while self._password_waiters:
                    loop, fut = self._password_waiters.popleft()
                    if fut.done():
                        continue
                    try:
                        loop.call_soon_threadsafe(self._wake_password_waiter, fut)
                        break
                    except RuntimeError:
                        continue

    def _release_password_slot(self):
        self.password_slots.release()
        if not isinstance(self.password_slots, _NotifyingBoundedSemaphore):
            self._notify_password_waiters(1)

    @contextmanager
    def password_slot(self):
        if not self.password_slots.acquire(blocking=False):
            raise Fault(429, "rate_limited")
        try:
            yield
        finally:
            self._release_password_slot()

    async def _acquire_password_slot_async(self, *, wait_timeout=None):
        if self.password_slots.acquire(blocking=False):
            return
        if wait_timeout is None or wait_timeout <= 0:
            raise Fault(429, "rate_limited")
        loop = asyncio.get_running_loop()
        deadline = time.monotonic() + wait_timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise Fault(429, "rate_limited")
            fut = loop.create_future()
            entry = (loop, fut)
            with self._password_wait_lock:
                if self.password_slots.acquire(blocking=False):
                    return
                self._password_waiters.append(entry)
            try:
                await asyncio.wait_for(fut, timeout=remaining)
            except BaseException as exc:
                removed = False
                with self._password_wait_lock:
                    try:
                        self._password_waiters.remove(entry)
                        removed = True
                    except ValueError:
                        pass
                if not removed and fut.done() and not fut.cancelled():
                    self._notify_password_waiters(1)
                if isinstance(exc, TimeoutError):
                    raise Fault(429, "rate_limited") from None
                raise
            if self.password_slots.acquire(blocking=False):
                return

    async def run_in_password_slot(self, operation, *args, wait_timeout=None):
        await self._acquire_password_slot_async(wait_timeout=wait_timeout)
        state_lock = Lock()
        state = "held"

        def run_with_slot():
            nonlocal state
            with state_lock:
                if state != "held":
                    return None
                state = "running"
            try:
                return operation(*args)
            finally:
                with state_lock:
                    should_release = state != "released"
                    state = "released"
                if should_release:
                    self._release_password_slot()

        try:
            return await run_in_threadpool(run_with_slot)
        finally:
            with state_lock:
                should_release = state == "held"
                if should_release:
                    state = "released"
            if should_release:
                self._release_password_slot()

    def password_work(self, operation, *args):
        with self.password_slot():
            return operation(*args)

    def verify_hash(self, hashed, password):
        try:
            return self.hasher.verify(hashed, password)
        except (VerificationError, InvalidHashError):
            return False

    def verify(self, hashed, password):
        return self.password_work(self.verify_hash, hashed, password)

    def revoke(self, db, uid, family=None):
        stmt = update(AuthSession).where(AuthSession.user_id == uid)
        if family:
            stmt = stmt.where(AuthSession.family_id == family)
        db.execute(stmt.values(revoked=True))

    def challenge(self, db, user, purpose):
        db.execute(
            update(Challenge)
            .where(Challenge.user_id == user.id, Challenge.purpose == purpose)
            .values(consumed=True)
        )
        cid, secret = str(uuid4()), secrets.token_urlsafe(32)
        token = cid + "." + secret
        db.add(
            Challenge(
                id=cid,
                user_id=user.id,
                purpose=purpose,
                token_hash=self.digest(token),
                expires=self.now() + 1800,
                attempts=0,
                consumed=False,
            )
        )
        return token

    def issue(self, db, user, device, family=None, expiry=None):
        sid = str(uuid4())
        access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        now = self.now()
        refresh_expires = expiry if expiry is not None else now + 2592000
        access_seconds = min(self.cfg.access_ttl_seconds, refresh_expires - now)
        if access_seconds <= 0:
            raise Fault(401, "auth")
        db.add(
            AuthSession(
                id=sid,
                user_id=user.id,
                family_id=family or sid,
                device_id=device,
                access_hash=self.digest(access),
                refresh_hash=self.digest(refresh),
                access_expires=now + access_seconds,
                refresh_expires=refresh_expires,
                rotated=False,
                revoked=False,
            )
        )
        return {
            "access_token": access,
            "refresh_token": refresh,
            "token_type": "bearer",
            "expires_in": access_seconds,
        }

    def current(self, credentials, *, connection=None):
        if not credentials or credentials.scheme.lower() != "bearer":
            raise Fault(401, "auth")
        with Session(self.engine if connection is None else connection) as db:
            row = db.execute(
                select(AuthSession, User)
                .join(User, User.id == AuthSession.user_id)
                .where(AuthSession.access_hash == self.digest(credentials.credentials))
            ).first()
            session, user = row if row else (None, None)
            if (
                not session
                or session.revoked
                or session.rotated
                or session.access_expires <= self.now()
            ):
                raise Fault(401, "auth")
            if user.status != "active":
                raise Fault(401, "auth")
            return user, session

    def locked_active_user(self, db, who, *, no_key_update=False, read_only=False):
        user = db.scalar(
            select(User)
            .where(User.id == who[0].id)
            .with_for_update(key_share=no_key_update, read=read_only)
        )
        session = db.get(AuthSession, who[1].id)
        if (
            not user
            or user.status != "active"
            or not session
            or session.revoked
            or session.rotated
            or session.access_expires <= self.now()
        ):
            raise Fault(401, "auth")
        return user

    def agreement_receipt(self, db, user_id, versions=CURRENT_AGREEMENTS):
        row = db.get(
            AccountAgreement,
            (user_id, versions.terms_version, versions.privacy_version),
        )
        return (
            AgreementReceipt(**versions.model_dump(), accepted_at=row.accepted_at)
            if row
            else None
        )

    def record_agreements(self, db, user_id, versions):
        if versions not in (CURRENT_AGREEMENTS, LEGACY_AGREEMENTS):
            raise Fault(409, "agreement_version_changed")
        receipt = self.agreement_receipt(db, user_id, versions)
        if receipt is None:
            receipt = AgreementReceipt(**versions.model_dump(), accepted_at=self.now())
            db.add(AccountAgreement(user_id=user_id, **receipt.model_dump()))
        return receipt

    def install(self, app, ensure_sync_consent):
        from app.schemas import Error

        router = APIRouter(
            prefix="/v1",
            responses={
                code: {"model": Error} for code in (400, 401, 403, 409, 422, 429, 503)
            },
        )

        def principal(
            request: Request,
            credentials: HTTPAuthorizationCredentials | None = Depends(self.bearer),
        ):
            who = getattr(request.state, "resource_principal", None)
            return who if who is not None else self.current(credentials)

        self.principal = principal

        @router.post("/auth/register", status_code=201, response_model=Tokens)
        def register(body: Registration, request: Request):
            self.rate(request, "register", body.email)
            if body.agreements is not None and body.agreements not in (
                CURRENT_AGREEMENTS,
                LEGACY_AGREEMENTS,
            ):
                raise Fault(409, "agreement_version_changed")
            password_hash = self.password_work(self.hasher.hash, body.password)
            with Session(self.engine) as db:
                # Serialize registration even for an email with no row yet.
                if self.engine.dialect.name == "postgresql":
                    lock = int(self.digest(body.email)[:15], 16)
                    db.execute(
                        text("SELECT pg_advisory_xact_lock(:key)"), {"key": lock}
                    )
                if db.scalar(select(User.id).where(User.email == body.email)):
                    raise Fault(409, "email_in_use")
                user = User(
                    id=str(uuid4()),
                    email=body.email,
                    password_hash=password_hash,
                    status="active",
                    created_at=self.now(),
                )
                db.add(user)
                try:
                    db.flush()
                except IntegrityError:
                    db.rollback()
                    if db.scalar(select(User.id).where(User.email == body.email)):
                        raise Fault(409, "email_in_use") from None
                    raise
                if body.agreements is not None:
                    self.record_agreements(db, user.id, body.agreements)
                if body.sync_consent is not None:
                    db.flush()
                    ensure_sync_consent(db, user.id, body.device_id, body.sync_consent)
                tokens = self.issue(db, user, body.device_id)
                self.audit(db, user.id, "registered")
                db.commit()
                return tokens

        @router.post("/auth/login", response_model=Tokens)
        async def login(body: Login, request: Request):
            await run_in_threadpool(self.rate, request, "login", body.email)

            def verify_attempt():
                account_key = None
                admitted = False
                password_hash = self.dummy
                with Session(self.engine) as db:
                    candidate = db.execute(
                        select(User.id, User.password_hash).where(
                            User.email == body.email, User.status == "active"
                        )
                    ).one_or_none()
                    if candidate is not None:
                        pepper = self.cfg.auth_pepper.get_secret_value().encode()
                        account_key = hmac.digest(
                            pepper, f"login:account:{candidate.id}".encode(), "sha256"
                        ).hex()
                        admitted = self.reserve_login_check(db, account_key)
                        db.commit()
                        if admitted:
                            password_hash = candidate.password_hash
                # A throttled account follows the same Argon2 and public failure path
                # as an unknown account, without checking the actual password hash.
                valid = self.verify_hash(password_hash, body.password)
                return candidate, account_key, admitted, password_hash, valid

            def finish_attempt(candidate, account_key, admitted, password_hash, valid):
                with Session(self.engine) as db:
                    # Serialize receipt issuance on SQLite, which ignores FOR UPDATE.
                    if (
                        self.engine.dialect.name == "sqlite"
                        and body.sync_consent == HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION
                    ):
                        db.execute(text("BEGIN IMMEDIATE"))
                    user = db.scalar(
                        select(User).where(User.email == body.email).with_for_update()
                    )
                    if (
                        not admitted
                        or not valid
                        or not user
                        or user.id != candidate.id
                        or user.status != "active"
                        or user.password_hash != password_hash
                    ):
                        self.audit(db, user.id if user else None, "login_failed")
                        db.commit()
                        raise Fault(401, "auth")
                    if body.sync_consent is not None:
                        if body.sync_consent == HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION:
                            self.record_agreements(db, user.id, CURRENT_AGREEMENTS)
                            db.flush()
                        ensure_sync_consent(
                            db, user.id, body.device_id, body.sync_consent
                        )
                    tokens = self.issue(db, user, body.device_id)
                    db.execute(delete(AuthRate).where(AuthRate.key == account_key))
                    self.audit(db, user.id, "login")
                    db.commit()
                    return tokens

            # Take a local slot on the event loop before attempting to reserve a
            # database-backed check so waiting logins hold neither shared worker
            # threads nor database connections, while binding slot release to the
            # worker thread's actual verification lifecycle.
            attempt = await self.run_in_password_slot(
                verify_attempt, wait_timeout=self.login_password_slot_wait_seconds
            )
            return await run_in_threadpool(finish_attempt, *attempt)

        @router.post("/auth/refresh", response_model=Tokens)
        def refresh(body: Refresh, request: Request):
            # Proof of an existing session uses its own quota, even when login is throttled.
            self.rate(request, "refresh", self.digest(body.refresh_token))
            with Session(self.engine) as db:
                prior = db.scalar(
                    select(AuthSession).where(
                        AuthSession.refresh_hash == self.digest(body.refresh_token)
                    )
                )
                if not prior:
                    raise Fault(401, "auth")
                # Always user -> session lock ordering, also used by password changes.
                user = db.scalar(
                    select(User).where(User.id == prior.user_id).with_for_update()
                )
                prior = db.scalar(
                    select(AuthSession)
                    .where(AuthSession.id == prior.id)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
                if prior is None or user is None:
                    raise Fault(401, "auth")
                if prior.rotated:
                    self.revoke(db, user.id, prior.family_id)
                    self.audit(db, user.id, "refresh_replay")
                    db.commit()
                    raise Fault(401, "auth")
                if (
                    prior.revoked
                    or prior.refresh_expires <= self.now()
                    or user.status != "active"
                ):
                    raise Fault(401, "auth")
                prior.rotated = True
                tokens = self.issue(
                    db, user, prior.device_id, prior.family_id, prior.refresh_expires
                )
                self.audit(db, user.id, "refresh")
                db.commit()
                return tokens

        @router.post("/auth/logout", status_code=204)
        def logout(who=Depends(principal)):
            user, session = who
            with Session(self.engine) as db:
                db.scalar(select(User).where(User.id == user.id).with_for_update())
                self.revoke(db, user.id, session.family_id)
                self.audit(db, user.id, "logout")
                db.commit()

        @router.post("/auth/logout-all", status_code=204)
        def logout_all(who=Depends(principal)):
            user, _ = who
            with Session(self.engine) as db:
                db.scalar(select(User).where(User.id == user.id).with_for_update())
                self.revoke(db, user.id)
                self.audit(db, user.id, "logout_all")
                db.commit()

        @router.post("/auth/password/forgot", status_code=202, response_model=Message)
        def forgot(body: Email, request: Request):
            self.rate(request, "forgot", body.email)
            token = None
            with Session(self.engine) as db:
                user = db.scalar(
                    select(User).where(User.email == body.email).with_for_update()
                )
                if (
                    user
                    and user.status == "active"
                    and user.email_verified_at is not None
                ):
                    token = self.challenge(db, user, "reset")
                    self.audit(db, user.id, "reset_requested")
                db.commit()
            if token:
                self.mailer.send(body.email, "reset", token)
            return {"status": "accepted"}

        @router.post("/auth/password/reset", response_model=Message)
        def reset(body: Reset, request: Request):
            cid = body.token.split(".")[0]
            self.rate(request, "reset", cid)
            token_hash = self.digest(body.token)
            with Session(self.engine) as db:
                candidate = db.get(Challenge, cid)
                candidate_valid = (
                    candidate is not None
                    and not candidate.consumed
                    and candidate.attempts < 5
                    and candidate.expires > self.now()
                    and candidate.purpose == "reset"
                    and hmac.compare_digest(candidate.token_hash, token_hash)
                )
            new_hash = (
                self.password_work(self.hasher.hash, body.password)
                if candidate_valid
                else None
            )
            with Session(self.engine) as db:
                challenge = db.get(Challenge, cid)
                if not challenge:
                    raise Fault(400, "invalid_challenge")
                user = db.scalar(
                    select(User).where(User.id == challenge.user_id).with_for_update()
                )
                challenge = db.scalar(
                    select(Challenge)
                    .where(Challenge.id == cid)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
                if challenge is None or user is None:
                    raise Fault(400, "invalid_challenge")
                challenge.attempts += 1
                valid = (
                    new_hash is not None
                    and not challenge.consumed
                    and challenge.attempts <= 5
                    and challenge.expires > self.now()
                    and challenge.purpose == "reset"
                    and hmac.compare_digest(challenge.token_hash, token_hash)
                    and user.status == "active"
                    and user.email_verified_at is not None
                )
                if not valid:
                    db.commit()
                    raise Fault(400, "invalid_challenge")
                user.password_hash = new_hash
                self.revoke(db, user.id)
                db.execute(
                    update(Challenge)
                    .where(Challenge.user_id == user.id, Challenge.purpose == "reset")
                    .values(consumed=True)
                )
                self.audit(db, user.id, "reset_completed")
                db.commit()
                return {"status": "completed"}

        @router.get("/me", response_model=Me)
        def me(
            who=Depends(principal),
            x_qingshi_privacy_version: str | None = Header(default=None),
        ):
            user, _ = who
            versions = (CURRENT_AGREEMENTS, LEGACY_AGREEMENTS)
            if x_qingshi_privacy_version != CURRENT_AGREEMENTS.privacy_version:
                versions = (LEGACY_AGREEMENTS, CURRENT_AGREEMENTS)
            with Session(self.engine) as db:
                return {
                    "id": user.id,
                    "email": user.email,
                    "status": user.status,
                    "email_verified": user.email_verified_at is not None,
                    "agreements": self.agreement_receipt(db, user.id, versions[0])
                    or self.agreement_receipt(db, user.id, versions[1]),
                }

        @router.put("/me/agreements", response_model=AgreementReceipt)
        def accept_agreements(body: AgreementVersions, who=Depends(principal)):
            with Session(self.engine) as db:
                user = self.locked_active_user(db, who)
                receipt = self.record_agreements(db, user.id, body)
                db.commit()
                return receipt

        @router.delete("/me", status_code=202, response_model=Deletion)
        def remove(body: Password, request: Request, who=Depends(principal)):
            self.rate(request, "delete", who[0].id)
            password_hash = who[0].password_hash
            if not self.verify(password_hash, body.password):
                raise Fault(400, "incorrect_password")
            with Session(self.engine) as db:
                # FOR NO KEY UPDATE (only non-key columns change here): still
                # excludes this user's enqueue/login/refresh, but not the FK
                # re-check (FOR KEY SHARE on users) a control-holding finish or
                # cancel takes; FOR UPDATE here then control below deadlocked.
                user = self.locked_active_user(db, who, no_key_update=True)
                if password_hash != user.password_hash:
                    raise Fault(400, "incorrect_password")
                user.status, user.delete_after = "deleting", self.now() + 30 * 86400
                self.revoke(db, user.id)
                db.execute(
                    update(Challenge)
                    .where(Challenge.user_id == user.id)
                    .values(consumed=True)
                )
                # Remove sensitive cached model content now; retain operation tombstones.
                self.ai_queue.delete_user_content(db, user.id)
                from app.health_sync import delete_user_sync

                delete_user_sync(db, user.id)
                self.audit(db, user.id, "deletion_requested")
                db.commit()
            return {"status": "deleting", "retention_days": 30}

        @router.post("/auth/password/change", status_code=204)
        def change(body: ChangePassword, request: Request, who=Depends(principal)):
            self.rate(request, "password_change", who[0].id)
            previous_hash = who[0].password_hash
            if not self.verify(previous_hash, body.current_password):
                raise Fault(400, "incorrect_password")
            new_hash = self.password_work(self.hasher.hash, body.password)
            with Session(self.engine) as db:
                user = self.locked_active_user(db, who)
                if previous_hash != user.password_hash:
                    raise Fault(400, "incorrect_password")
                user.password_hash = new_hash
                self.revoke(db, user.id)
                db.execute(
                    update(Challenge)
                    .where(Challenge.user_id == user.id, Challenge.purpose == "reset")
                    .values(consumed=True)
                )
                self.audit(db, user.id, "password_changed")
                db.commit()

        app.include_router(router)

    def metrics(self):
        with Session(self.engine) as db:
            return {
                "deleting_overdue": db.scalar(
                    select(func.count())
                    .select_from(User)
                    .where(
                        User.status == "deleting",
                        User.delete_after.is_not(None),
                        User.delete_after <= self.now(),
                    )
                )
            }

    def purge(self, *, limit=100):
        """Finalize one bounded account batch plus bounded expired auth rows."""
        from app.health_sync import delete_user_sync

        with Session(self.engine) as db, db.begin():
            users = db.scalars(
                select(User)
                .where(User.status == "deleting", User.delete_after <= self.now())
                .order_by(User.delete_after, User.id)
                .with_for_update(skip_locked=True)
                .limit(limit)
            ).all()
            for user in users:
                user.email = None
                user.password_hash = "!deleted"
                user.status = "deleted"
                user.email_verified_at = None
                db.execute(delete(Challenge).where(Challenge.user_id == user.id))
                db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
                db.execute(
                    delete(AccountAgreement).where(AccountAgreement.user_id == user.id)
                )
                delete_user_sync(db, user.id)
                self.audit(db, user.id, "deletion_finalized")
            more = len(users) == limit
            cleanups = (
                (
                    Challenge,
                    Challenge.id,
                    Challenge.expires,
                    Challenge.expires < self.now() - 86400,
                ),
                (
                    AuthSession,
                    AuthSession.id,
                    AuthSession.refresh_expires,
                    AuthSession.refresh_expires < self.now() - 86400,
                ),
                (
                    SecurityAudit,
                    SecurityAudit.id,
                    SecurityAudit.created_at,
                    SecurityAudit.created_at < self.now() - 90 * 86400,
                ),
                (
                    AuthRate,
                    AuthRate.key,
                    AuthRate.window,
                    AuthRate.window < self.now() // 900 - 1,
                ),
            )
            for model, key, expired_at, expired in cleanups:
                keys = select(key).where(expired).order_by(expired_at, key).limit(limit)
                result = db.execute(
                    delete(model)
                    .where(key.in_(keys))
                    .execution_options(synchronize_session=False)
                )
                more = more or result.rowcount == limit
            return more
