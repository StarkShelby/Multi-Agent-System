"""Email OTP generation/delivery and Google/GitHub OAuth 2.0 integration."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import smtplib
from email.message import EmailMessage
from typing import Any, Optional
from urllib.parse import urlencode, urlparse

import httpx

from backend.auth import get_jwt_secret
from backend.config import (
    get_auth_provider_status,
    get_cors_origins,
    get_frontend_url,
    get_logger,
    redact_secrets,
)

logger = get_logger("researchflow.auth")

OTP_TTL_SECONDS = 600  # 10 minutes
OTP_RESEND_COOLDOWN_SECONDS = 30
OTP_MAX_ATTEMPTS = 5
OAUTH_STATE_TTL_SECONDS = 600


def generate_otp_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp_code(email: str, code: str) -> str:
    key = get_jwt_secret().encode("utf-8")
    msg = f"{email.strip().lower()}:{code.strip()}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def verify_otp_hash(email: str, code: str, expected_hash: str) -> bool:
    actual = hash_otp_code(email, code)
    return hmac.compare_digest(actual, expected_hash)


def deliver_otp_email(email: str, code: str, name: Optional[str] = None) -> str:
    """Send 6-digit OTP via SMTP when configured, or dev console preview locally."""
    provider_status = get_auth_provider_status()["otp"]
    if provider_status["smtp_configured"]:
        smtp_host = os.getenv("SMTP_HOST", "").strip()
        smtp_port = int(os.getenv("SMTP_PORT", "587"))
        smtp_user = os.getenv("SMTP_USER", "").strip() or os.getenv(
            "SMTP_USERNAME", ""
        ).strip()
        smtp_pass = os.getenv("SMTP_PASSWORD", "").strip()
        smtp_from = (
            os.getenv("SMTP_FROM", "").strip()
            or os.getenv("SMTP_FROM_EMAIL", "").strip()
            or smtp_user
        )
        use_ssl = os.getenv("SMTP_USE_SSL", "").strip().lower() == "true" or smtp_port == 465

        greeting = f"Hi {name}," if name else "Hello,"
        msg = EmailMessage()
        msg["Subject"] = f"Your ResearchFlow verification code: {code}"
        msg["From"] = smtp_from
        msg["To"] = email
        msg.set_content(
            f"{greeting}\n\n"
            f"Your ResearchFlow one-time verification code is:\n\n"
            f"    {code}\n\n"
            f"This code expires in {OTP_TTL_SECONDS // 60} minutes. "
            f"If you did not request this code, you can ignore this email.\n"
        )

        if use_ssl:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=12) as server:
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=12) as server:
                server.ehlo()
                if server.has_extn("STARTTLS"):
                    server.starttls()
                    server.ehlo()
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)

        logger.info("Sent OTP verification email to %s via SMTP", email)
        return "email"

    if provider_status["delivery"] == "dev_console":
        logger.info(
            "[DEV OTP PREVIEW] Verification code for %s is %s (configure SMTP_HOST and SMTP_FROM/SMTP_FROM_EMAIL for real email delivery)",
            email,
            code,
        )
        return "dev_console"

    raise RuntimeError("EMAIL_DELIVERY_NOT_CONFIGURED")


def sanitize_frontend_redirect(candidate: Optional[str]) -> str:
    """Validate OAuth frontend redirect target against allowed origins."""
    default_url = get_frontend_url()
    if not candidate:
        return default_url
    try:
        parsed = urlparse(candidate)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            return default_url
        origin = f"{parsed.scheme}://{parsed.netloc}"
        allowed = set(get_cors_origins()) | {default_url}
        if origin in allowed:
            return origin
    except Exception:
        pass
    return default_url


def _get_oauth_credentials(provider: str, callback_url: str) -> dict[str, str]:
    if provider == "google":
        client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
        client_secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
        redirect_uri = os.getenv("GOOGLE_REDIRECT_URI", "").strip() or callback_url
        if not client_id or not client_secret:
            raise ValueError(
                "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env."
            )
        return {
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
        }

    if provider == "github":
        client_id = os.getenv("GITHUB_CLIENT_ID", "").strip()
        client_secret = os.getenv("GITHUB_CLIENT_SECRET", "").strip()
        redirect_uri = os.getenv("GITHUB_REDIRECT_URI", "").strip() or callback_url
        if not client_id or not client_secret:
            raise ValueError(
                "GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env."
            )
        return {
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
        }

    raise ValueError(f"Unsupported OAuth provider: {provider}")


def build_oauth_authorize_url(
    provider: str, state: str, callback_url: str
) -> str:
    creds = _get_oauth_credentials(provider, callback_url)
    if provider == "google":
        params = urlencode(
            {
                "client_id": creds["client_id"],
                "redirect_uri": creds["redirect_uri"],
                "response_type": "code",
                "scope": "openid email profile",
                "state": state,
                "access_type": "online",
                "prompt": "select_account",
            }
        )
        return f"https://accounts.google.com/o/oauth2/v2/auth?{params}"

    if provider == "github":
        params = urlencode(
            {
                "client_id": creds["client_id"],
                "redirect_uri": creds["redirect_uri"],
                "scope": "read:user user:email",
                "state": state,
            }
        )
        return f"https://github.com/login/oauth/authorize?{params}"

    raise ValueError(f"Unsupported OAuth provider: {provider}")


async def exchange_oauth_code_for_profile(
    provider: str, code: str, callback_url: str
) -> dict[str, Any]:
    """Exchange OAuth authorization code with provider and return verified user info."""
    creds = _get_oauth_credentials(provider, callback_url)

    async with httpx.AsyncClient(timeout=12.0) as client:
        if provider == "google":
            token_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "client_id": creds["client_id"],
                    "client_secret": creds["client_secret"],
                    "code": code,
                    "grant_type": "authorization_code",
                    "redirect_uri": creds["redirect_uri"],
                },
            )
            if not token_resp.is_success:
                logger.warning(
                    "Google token exchange failed (%s): %s",
                    token_resp.status_code,
                    redact_secrets(token_resp.text[:200]),
                )
                raise RuntimeError("Failed to exchange Google authorization code.")

            access_token = token_resp.json().get("access_token")
            if not access_token:
                raise RuntimeError("Google did not return an access token.")

            info_resp = await client.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if not info_resp.is_success:
                raise RuntimeError("Failed to retrieve Google user profile.")

            profile = info_resp.json()
            email = (profile.get("email") or "").strip().lower()
            if not email or not profile.get("email_verified", True):
                raise RuntimeError("Google account does not have a verified email address.")

            return {
                "provider_user_id": str(profile["sub"]),
                "email": email,
                "name": (profile.get("name") or email.split("@")[0]).strip(),
                "avatar_url": profile.get("picture"),
            }

        if provider == "github":
            token_resp = await client.post(
                "https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={
                    "client_id": creds["client_id"],
                    "client_secret": creds["client_secret"],
                    "code": code,
                    "redirect_uri": creds["redirect_uri"],
                },
            )
            if not token_resp.is_success:
                logger.warning(
                    "GitHub token exchange failed (%s): %s",
                    token_resp.status_code,
                    redact_secrets(token_resp.text[:200]),
                )
                raise RuntimeError("Failed to exchange GitHub authorization code.")

            token_data = token_resp.json()
            access_token = token_data.get("access_token")
            if not access_token:
                raise RuntimeError(
                    token_data.get("error_description")
                    or "GitHub did not return an access token."
                )

            gh_headers = {
                "Authorization": f"Bearer {access_token}",
                "Accept": "application/vnd.github+json",
            }
            user_resp = await client.get("https://api.github.com/user", headers=gh_headers)
            if not user_resp.is_success:
                raise RuntimeError("Failed to retrieve GitHub user profile.")
            gh_user = user_resp.json()

            email = (gh_user.get("email") or "").strip().lower()
            if not email:
                emails_resp = await client.get(
                    "https://api.github.com/user/emails", headers=gh_headers
                )
                if emails_resp.is_success:
                    emails = emails_resp.json()
                    verified = [e for e in emails if e.get("verified")]
                    primary = next((e for e in verified if e.get("primary")), None)
                    chosen = primary or (verified[0] if verified else None)
                    if chosen:
                        email = (chosen.get("email") or "").strip().lower()

            if not email:
                raise RuntimeError(
                    "GitHub account has no accessible verified email address."
                )

            return {
                "provider_user_id": str(gh_user["id"]),
                "email": email,
                "name": (
                    gh_user.get("name") or gh_user.get("login") or email.split("@")[0]
                ).strip(),
                "avatar_url": gh_user.get("avatar_url"),
            }

    raise ValueError(f"Unsupported OAuth provider: {provider}")
