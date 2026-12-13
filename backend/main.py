"""FastAPI server exposing the Multi-Agent Research System with OTP, OAuth & SSE."""

from __future__ import annotations

import asyncio
import json
import secrets
import time
from contextlib import asynccontextmanager
from typing import Literal, Optional
from urllib.parse import urlencode

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from backend.auth import (
    create_access_token,
    decode_access_token,
    hash_password,
    normalize_email,
    validate_password,
    verify_password,
)
from backend.config import (
    DEFAULT_STAGE_TIMEOUT_SECONDS,
    MAX_TOPIC_LENGTH,
    MIN_TOPIC_LENGTH,
    get_auth_provider_status,
    get_cors_origins,
    get_environment_status,
    get_logger,
    redact_secrets,
)
from backend.database import ResearchDatabase
from backend.otp_oauth import (
    OAUTH_STATE_TTL_SECONDS,
    OTP_MAX_ATTEMPTS,
    OTP_RESEND_COOLDOWN_SECONDS,
    OTP_TTL_SECONDS,
    build_oauth_authorize_url,
    deliver_otp_email,
    exchange_oauth_code_for_profile,
    generate_otp_code,
    hash_otp_code,
    sanitize_frontend_redirect,
    verify_otp_hash,
)
from backend.parsers import STAGE_ORDER
from backend.runner import PipelineRunner

logger = get_logger("researchflow.api")


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., max_length=254)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters long.")
        return cleaned

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return normalize_email(value)

    @field_validator("password")
    @classmethod
    def check_password(cls, value: str) -> str:
        
        
        return validate_password(value)


class LoginRequest(BaseModel):
    email: str = Field(..., max_length=254)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return normalize_email(value)


class OtpRequestPayload(BaseModel):
    email: str = Field(..., max_length=254)
    name: Optional[str] = Field(default=None, max_length=80)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return normalize_email(value)

    @field_validator("name")
    @classmethod
    def clean_optional_name(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = " ".join(value.strip().split())
        return cleaned or None


class OtpVerifyPayload(BaseModel):
    email: str = Field(..., max_length=254)
    code: str = Field(..., min_length=6, max_length=6)
    name: Optional[str] = Field(default=None, max_length=80)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return normalize_email(value)

    @field_validator("code")
    @classmethod
    def validate_code(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned.isdigit() or len(cleaned) != 6:
            raise ValueError("Verification code must be a 6-digit number.")
        return cleaned


class OAuthExchangePayload(BaseModel):
    provider: Literal["google", "github"]
    code: str = Field(..., min_length=10, max_length=256)


class CreateResearchRequest(BaseModel):
    topic: str = Field(..., description="Research topic or question")
    max_stage_timeout: int = Field(
        default=DEFAULT_STAGE_TIMEOUT_SECONDS,
        ge=15,
        le=600,
        description="Per-stage timeout in seconds (15–600)",
    )

    @field_validator("topic")
    @classmethod
    def validate_topic(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < MIN_TOPIC_LENGTH:
            raise ValueError(
                f"Research topic must be at least {MIN_TOPIC_LENGTH} characters long."
            )
        if len(cleaned) > MAX_TOPIC_LENGTH:
            raise ValueError(
                f"Research topic cannot exceed {MAX_TOPIC_LENGTH} characters."
            )
        return cleaned


class RetryResearchRequest(BaseModel):
    from_stage: Optional[Literal["search", "reader", "writer", "critic"]] = None


class UpdateResearchRequest(BaseModel):
    is_saved: bool


def _error_response(
    status_code: int, code: str, message: str, details: Optional[dict] = None
) -> JSONResponse:
    payload: dict = {"error": {"code": code, "message": message}}
    if details:
        payload["error"]["details"] = details
    return JSONResponse(status_code=status_code, content=payload)


def create_app(
    database: Optional[ResearchDatabase] = None,
    pipeline_runner: Optional[PipelineRunner] = None,
) -> FastAPI:
    db = database or ResearchDatabase()
    runner = pipeline_runner or PipelineRunner(db)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        db.init_db()
        recovered = db.recover_interrupted_sessions()
        if recovered:
            logger.info("Recovered %d interrupted research session(s).", recovered)
        yield
        runner.shutdown()

    app = FastAPI(
        title="ResearchFlow API",
        version="1.2.0",
        description="Authenticated REST & SSE API layer with Email OTP and OAuth 2.0.",
        lifespan=lifespan,
        telemetry={"tracing": False, "metrics": False, "logs": False},
    )

    app.state.db = db
    app.state.runner = runner

    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_cors_origins(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    def _authenticate_token(raw_token: Optional[str]) -> dict:
        if not raw_token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "UNAUTHORIZED",
                    "message": "Authentication required. Please sign in.",
                },
            )
        claims = decode_access_token(raw_token)
        if not claims:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "TOKEN_EXPIRED_OR_INVALID",
                    "message": "Your session expired or is invalid. Please sign in again.",
                },
            )
        user = db.get_user_by_id(claims["sub"])
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "USER_NOT_FOUND",
                    "message": "User account no longer exists. Please sign in again.",
                },
            )
        return user

    def get_current_user(
        authorization: Optional[str] = Header(default=None),
    ) -> dict:
        token = None
        if authorization and authorization.lower().startswith("bearer "):
            token = authorization[7:].strip()
        return _authenticate_token(token)

    def get_current_user_sse(
        authorization: Optional[str] = Header(default=None),
        token: Optional[str] = Query(default=None),
    ) -> dict:
        raw_token = None
        if authorization and authorization.lower().startswith("bearer "):
            raw_token = authorization[7:].strip()
        elif token:
            raw_token = token.strip()
        return _authenticate_token(raw_token)

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException):
        if isinstance(exc.detail, dict) and "code" in exc.detail:
            return _error_response(
                exc.status_code,
                exc.detail["code"],
                exc.detail.get("message", "Request error"),
            )
        return _error_response(
            exc.status_code,
            "HTTP_ERROR",
            str(exc.detail or "Request failed"),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _request: Request, exc: RequestValidationError
    ):
        first = exc.errors()[0] if exc.errors() else {}
        msg = first.get("msg", "Invalid request payload.")
        if msg.startswith("Value error, "):
            msg = msg[len("Value error, ") :]
        return _error_response(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "VALIDATION_ERROR",
            msg,
            details={"fields": [str(e.get("loc", [])) for e in exc.errors()]},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception):
        logger.exception(
            "Unhandled API error: %s", redact_secrets(f"{type(exc).__name__}: {exc}")
        )
        return _error_response(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "INTERNAL_SERVER_ERROR",
            "An unexpected server error occurred. Please try again.",
        )

    @app.get("/api/health")
    async def health_check():
        db_ok = True
        try:
            db.init_db()
        except Exception as exc:
            db_ok = False
            logger.error("Health check DB error: %s", redact_secrets(str(exc)))

        return {
            "status": "ok" if db_ok else "degraded",
            "service": "ResearchFlow API",
            "version": "1.2.0",
            "database": "connected" if db_ok else "error",
            "active_jobs": runner.active_count(),
            "environment": get_environment_status(),
            "auth_providers": get_auth_provider_status(),
            "limits": {
                "min_topic_length": MIN_TOPIC_LENGTH,
                "max_topic_length": MAX_TOPIC_LENGTH,
                "default_stage_timeout": DEFAULT_STAGE_TIMEOUT_SECONDS,
            },
        }

    # --- Auth Discovery, OTP & OAuth Endpoints ---

    @app.get("/api/auth/providers")
    async def list_auth_providers():
        return get_auth_provider_status()

    @app.post("/api/auth/otp/request")
    async def request_email_otp(payload: OtpRequestPayload):
        latest = db.get_latest_otp(payload.email)
        now = int(time.time())
        if latest and (now - int(latest["created_at"])) < OTP_RESEND_COOLDOWN_SECONDS:
            wait_sec = OTP_RESEND_COOLDOWN_SECONDS - (now - int(latest["created_at"]))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "code": "OTP_COOLDOWN",
                    "message": f"Please wait {wait_sec}s before requesting another verification code.",
                },
            )

        code = generate_otp_code()
        code_hash = hash_otp_code(payload.email, code)
        expires_at = now + OTP_TTL_SECONDS
        db.create_otp_record(
            email=payload.email,
            code_hash=code_hash,
            expires_at=expires_at,
            name=payload.name,
        )

        try:
            delivery = deliver_otp_email(payload.email, code, payload.name)
        except RuntimeError as exc:
            if str(exc) == "EMAIL_DELIVERY_NOT_CONFIGURED":
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail={
                        "code": "EMAIL_DELIVERY_NOT_CONFIGURED",
                        "message": "Email OTP delivery is not configured on the server. Set SMTP_HOST and SMTP_FROM (or SMTP_FROM_EMAIL).",
                    },
                )
            raise
        except Exception as exc:
            logger.error("SMTP delivery error: %s", redact_secrets(str(exc)))
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail={
                    "code": "EMAIL_DELIVERY_FAILED",
                    "message": "Failed to send verification email. Verify your SMTP credentials.",
                },
            )

        response: dict = {
            "sent": True,
            "email": payload.email,
            "delivery": delivery,
            "expires_in": OTP_TTL_SECONDS,
            "cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
        }
        if delivery == "dev_console":
            response["dev_otp"] = code
        return response

    @app.post("/api/auth/otp/verify")
    async def verify_email_otp(payload: OtpVerifyPayload):
        record = db.get_latest_otp(payload.email)
        now = int(time.time())
        if not record:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "OTP_NOT_FOUND",
                    "message": "No active verification code found. Request a new 6-digit code.",
                },
            )

        if now > int(record["expires_at"]):
            db.consume_otp(record["id"])
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "OTP_EXPIRED",
                    "message": "This verification code has expired. Please request a new one.",
                },
            )

        if int(record["attempts"]) >= OTP_MAX_ATTEMPTS:
            db.consume_otp(record["id"])
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "code": "OTP_MAX_ATTEMPTS",
                    "message": "Too many incorrect attempts. Please request a new verification code.",
                },
            )

        if not verify_otp_hash(payload.email, payload.code, record["code_hash"]):
            attempts = db.increment_otp_attempts(record["id"])
            remaining = max(0, OTP_MAX_ATTEMPTS - attempts)
            if remaining == 0:
                db.consume_otp(record["id"])
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "INVALID_OTP",
                    "message": (
                        f"Incorrect verification code. {remaining} attempt(s) remaining."
                        if remaining > 0
                        else "Maximum attempts reached. Please request a new verification code."
                    ),
                },
            )

        db.consume_otp(record["id"])

        existing = db.get_user_with_hash_by_email(payload.email)
        if existing:
            user = db.touch_user_login(existing["id"], email_verified=True)
        else:
            display_name = (
                payload.name
                or record.get("name")
                or payload.email.split("@")[0].replace(".", " ").title()
            )
            user = db.create_user(
                name=display_name[:80],
                email=payload.email,
                password_hash="",
                email_verified=True,
                auth_provider="otp",
            )

        token = create_access_token(user_id=user["id"], email=user["email"])
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": user,
        }

    @app.get("/api/auth/oauth/{provider}/start")
    async def oauth_start(
        provider: Literal["google", "github"],
        request: Request,
        redirect_to: Optional[str] = Query(default=None),
    ):
        callback_url = str(request.url_for("oauth_callback", provider=provider))
        state = secrets.token_urlsafe(32)
        frontend_origin = sanitize_frontend_redirect(redirect_to)

        try:
            authorize_url = build_oauth_authorize_url(
                provider=provider, state=state, callback_url=callback_url
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={"code": "OAUTH_NOT_CONFIGURED", "message": str(exc)},
            )

        db.store_oauth_token(
            nonce=state,
            kind="state",
            provider=provider,
            payload={"frontend_origin": frontend_origin},
            expires_at=int(time.time()) + OAUTH_STATE_TTL_SECONDS,
        )
        return {"authorize_url": authorize_url, "provider": provider}

    @app.get("/api/auth/oauth/{provider}/callback", name="oauth_callback")
    async def oauth_callback(
        provider: Literal["google", "github"],
        request: Request,
        code: Optional[str] = Query(default=None),
        state: Optional[str] = Query(default=None),
        error: Optional[str] = Query(default=None),
    ):
        state_record = (
            db.consume_oauth_token(state, kind="state", provider=provider)
            if state
            else None
        )
        frontend_origin = sanitize_frontend_redirect(
            state_record["payload"].get("frontend_origin") if state_record else None
        )

        if error:
            params = urlencode({"oauth_error": f"{provider.title()} sign-in was cancelled or denied."})
            return RedirectResponse(url=f"{frontend_origin}/login?{params}", status_code=302)

        if not state_record or not code:
            params = urlencode({"oauth_error": "Invalid or expired OAuth state. Please try again."})
            return RedirectResponse(url=f"{frontend_origin}/login?{params}", status_code=302)

        callback_url = str(request.url_for("oauth_callback", provider=provider))
        try:
            profile = await exchange_oauth_code_for_profile(
                provider=provider, code=code, callback_url=callback_url
            )
        except Exception as exc:
            logger.error("OAuth callback error (%s): %s", provider, redact_secrets(str(exc)))
            params = urlencode({"oauth_error": str(exc) or f"{provider.title()} authentication failed."})
            return RedirectResponse(url=f"{frontend_origin}/login?{params}", status_code=302)

        user = db.upsert_oauth_user(
            provider=provider,
            provider_user_id=profile["provider_user_id"],
            email=profile["email"],
            name=profile["name"],
            avatar_url=profile.get("avatar_url"),
        )

        exchange_code = secrets.token_urlsafe(32)
        db.store_oauth_token(
            nonce=exchange_code,
            kind="exchange",
            provider=provider,
            payload={"user_id": user["id"]},
            expires_at=int(time.time()) + 60,
        )
        params = urlencode({"provider": provider, "code": exchange_code})
        return RedirectResponse(
            url=f"{frontend_origin}/auth/callback?{params}", status_code=302
        )

    @app.post("/api/auth/oauth/exchange")
    async def oauth_exchange(payload: OAuthExchangePayload):
        record = db.consume_oauth_token(
            payload.code, kind="exchange", provider=payload.provider
        )
        if not record:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "INVALID_OAUTH_CODE",
                    "message": "OAuth sign-in session expired. Please try again.",
                },
            )
        user_id = record["payload"].get("user_id")
        user = db.get_user_by_id(user_id) if user_id else None
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "USER_NOT_FOUND",
                    "message": "Unable to locate user account.",
                },
            )
        token = create_access_token(user_id=user["id"], email=user["email"])
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": user,
        }

    # --- Classic Password Auth (kept for backward compatibility) ---

    @app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
    async def register_user(payload: RegisterRequest):
        try:
            pw_hash = hash_password(payload.password)
            user = db.create_user(
                name=payload.name,
                email=payload.email,
                password_hash=pw_hash,
                email_verified=False,
                auth_provider="password",
            )
        except ValueError as exc:
            if str(exc) == "EMAIL_EXISTS":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "EMAIL_ALREADY_REGISTERED",
                        "message": "An account with this email already exists. Please sign in with OTP or password.",
                    },
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_REGISTRATION", "message": str(exc)},
            )

        token = create_access_token(user_id=user["id"], email=user["email"])
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": user,
        }

    @app.post("/api/auth/login")
    async def login_user(payload: LoginRequest):
        record = db.get_user_with_hash_by_email(payload.email)
        if not record:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "INVALID_CREDENTIALS",
                    "message": "Invalid email or password.",
                },
            )
        if not record["password_hash"]:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "PASSWORDLESS_ACCOUNT",
                    "message": "This account uses Email OTP or OAuth sign-in. Use a 6-digit OTP code or OAuth button.",
                },
            )
        if not verify_password(payload.password, record["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "INVALID_CREDENTIALS",
                    "message": "Invalid email or password.",
                },
            )
        user = db.touch_user_login(record["id"])
        token = create_access_token(user_id=user["id"], email=user["email"])
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": user,
        }

    @app.get("/api/auth/me")
    async def get_me(current_user: dict = Depends(get_current_user)):
        return {"user": current_user}

    @app.post("/api/auth/logout")
    async def logout_user():
        return {"logged_out": True}

    # --- User-Scoped Research Endpoints ---

    @app.post("/api/research", status_code=status.HTTP_202_ACCEPTED)
    async def create_research(
        payload: CreateResearchRequest,
        current_user: dict = Depends(get_current_user),
    ):
        session = db.create_session(
            topic=payload.topic,
            max_stage_timeout=payload.max_stage_timeout,
            user_id=current_user["id"],
        )
        started = runner.start_session(session["id"], start_from_stage="search")
        return started

    @app.get("/api/research")
    async def list_research(
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
        status_filter: Optional[str] = Query(default=None, alias="status"),
        saved_only: bool = Query(default=False),
        q: Optional[str] = Query(default=None),
        current_user: dict = Depends(get_current_user),
    ):
        return db.list_sessions(
            limit=limit,
            offset=offset,
            status=status_filter,
            saved_only=saved_only,
            query=q,
            user_id=current_user["id"],
        )

    @app.get("/api/research/{session_id}")
    async def get_research(
        session_id: str,
        current_user: dict = Depends(get_current_user),
    ):
        session = db.get_session(session_id, user_id=current_user["id"])
        if not session:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "SESSION_NOT_FOUND",
                    "message": "Research session not found.",
                },
            )
        return session

    @app.get("/api/research/{session_id}/events")
    async def stream_research_events(
        session_id: str,
        request: Request,
        current_user: dict = Depends(get_current_user_sse),
    ):
        session = db.get_session(session_id, user_id=current_user["id"])
        if not session:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "SESSION_NOT_FOUND",
                    "message": "Research session not found.",
                },
            )

        loop = asyncio.get_running_loop()
        queue = runner.event_bus.subscribe(session_id, loop)

        async def event_generator():
            try:
                latest = db.get_session(session_id, user_id=current_user["id"]) or session
                yield f"event: session\ndata: {json.dumps(latest)}\n\n"
                if latest["status"] in ("completed", "partial_failed", "failed"):
                    return

                while True:
                    if await request.is_disconnected():
                        break
                    try:
                        payload = await asyncio.wait_for(queue.get(), timeout=12.0)
                        yield f"event: session\ndata: {json.dumps(payload)}\n\n"
                        if payload.get("status") in (
                            "completed",
                            "partial_failed",
                            "failed",
                        ):
                            break
                    except asyncio.TimeoutError:
                        current = db.get_session(session_id, user_id=current_user["id"])
                        yield f"event: heartbeat\ndata: {json.dumps({'status': current['status'] if current else 'unknown'})}\n\n"
                        if current and current["status"] in (
                            "completed",
                            "partial_failed",
                            "failed",
                        ):
                            yield f"event: session\ndata: {json.dumps(current)}\n\n"
                            break
            finally:
                runner.event_bus.unsubscribe(session_id, queue)

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.post("/api/research/{session_id}/retry", status_code=status.HTTP_202_ACCEPTED)
    async def retry_research(
        session_id: str,
        payload: Optional[RetryResearchRequest] = None,
        current_user: dict = Depends(get_current_user),
    ):
        session = db.get_session(session_id, user_id=current_user["id"])
        if not session:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "SESSION_NOT_FOUND",
                    "message": "Research session not found.",
                },
            )

        if runner.is_running(session_id) or session["status"] in ("queued", "running"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "SESSION_ALREADY_RUNNING",
                    "message": "This research session is currently running.",
                },
            )

        target_stage = payload.from_stage if payload and payload.from_stage else None
        if not target_stage:
            target_stage = session.get("failed_stage")
            if not target_stage:
                for st in STAGE_ORDER:
                    if session["stages"].get(st, {}).get("status") != "completed":
                        target_stage = st
                        break
                target_stage = target_stage or "search"

        try:
            updated = runner.start_session(session_id, start_from_stage=target_stage)
            return updated
        except RuntimeError as exc:
            if str(exc) == "SESSION_ALREADY_RUNNING":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "SESSION_ALREADY_RUNNING",
                        "message": "This research session is already running.",
                    },
                )
            raise
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_RETRY_STAGE", "message": str(exc)},
            )

    @app.patch("/api/research/{session_id}")
    async def update_research(
        session_id: str,
        payload: UpdateResearchRequest,
        current_user: dict = Depends(get_current_user),
    ):
        updated = db.toggle_saved(
            session_id, payload.is_saved, user_id=current_user["id"]
        )
        if not updated:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "SESSION_NOT_FOUND",
                    "message": "Research session not found.",
                },
            )
        return updated

    @app.delete("/api/research/{session_id}")
    async def delete_research(
        session_id: str,
        current_user: dict = Depends(get_current_user),
    ):
        if runner.is_running(session_id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "SESSION_RUNNING",
                    "message": "Cannot delete a research session while it is actively running.",
                },
            )
        deleted = db.delete_session(session_id, user_id=current_user["id"])
        if not deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "SESSION_NOT_FOUND",
                    "message": "Research session not found.",
                },
            )
        return {"deleted": True, "id": session_id}

    return app


app = create_app()
