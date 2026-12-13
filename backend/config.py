"""Configuration, logging, and secret redaction utilities."""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")

DB_PATH = Path(os.getenv("RESEARCH_DB_PATH", str(PROJECT_ROOT / "research_history.db")))

DEFAULT_STAGE_TIMEOUT_SECONDS = max(
    15, min(600, int(os.getenv("RESEARCH_STAGE_TIMEOUT", "120")))
)
MIN_TOPIC_LENGTH = 3
MAX_TOPIC_LENGTH = 2000

_DEFAULT_CORS = [
    "https://multi-agent-system-ivory.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]


def get_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "")
    if not raw.strip():
        return _DEFAULT_CORS
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


SECRET_ENV_KEYS = (
    "GROQ_API_KEY",
    "TAVILY_API_KEY",
    "OPENAI_API_KEY",
    "MISTRAL_API_KEY",
    "SMTP_PASSWORD",
    "GOOGLE_CLIENT_SECRET",
    "GITHUB_CLIENT_SECRET",
    "JWT_SECRET_KEY",
    "RESEARCHFLOW_AUTH_SECRET",
)

_TOKEN_PATTERNS = (
    re.compile(r"\bgsk_[A-Za-z0-9_\-]{10,}\b"),
    re.compile(r"\btvly-[A-Za-z0-9_\-]{10,}\b"),
    re.compile(r"\bsk-[A-Za-z0-9_\-]{10,}\b"),
    re.compile(r"(?i)(bearer\s+)[A-Za-z0-9_\-\.]{10,}"),
    re.compile(r"(?i)(api[_-]?key\s*[=:]\s*)['\"]?[A-Za-z0-9_\-]{8,}['\"]?"),
)


def redact_secrets(text: str) -> str:
    """Remove any configured API key values or common token patterns from text."""
    if not text:
        return ""
    sanitized = str(text)
    for env_key in SECRET_ENV_KEYS:
        val = os.getenv(env_key, "").strip()
        if val and len(val) >= 6:
            sanitized = sanitized.replace(val, "[REDACTED]")
    for pattern in _TOKEN_PATTERNS:
        if pattern.groups:
            sanitized = pattern.sub(r"\1[REDACTED]", sanitized)
        else:
            sanitized = pattern.sub("[REDACTED]", sanitized)
    return sanitized


def get_auth_provider_status() -> dict:
    """Return non-secret configuration status for OTP email and OAuth providers."""
    smtp_user = os.getenv("SMTP_USER", "").strip() or os.getenv(
        "SMTP_USERNAME", ""
    ).strip()
    smtp_from = (
        os.getenv("SMTP_FROM", "").strip()
        or os.getenv("SMTP_FROM_EMAIL", "").strip()
        or smtp_user
    )
    smtp_configured = bool(
        os.getenv("SMTP_HOST", "").strip() and smtp_from
    )
    app_env = os.getenv("APP_ENV", "development").strip().lower()
    allow_dev_preview = app_env != "production" and os.getenv("ALLOW_DEV_OTP_PREVIEW", "true").strip().lower() != "false"
    google_configured = bool(
        os.getenv("GOOGLE_CLIENT_ID", "").strip() and os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
    )
    github_configured = bool(
        os.getenv("GITHUB_CLIENT_ID", "").strip() and os.getenv("GITHUB_CLIENT_SECRET", "").strip()
    )
    return {
        "otp": {
            "enabled": smtp_configured or allow_dev_preview,
            "delivery": "email" if smtp_configured else ("dev_console" if allow_dev_preview else "unconfigured"),
            "smtp_configured": smtp_configured,
        },
        "oauth": {
            "google": google_configured,
            "github": github_configured,
        },
    }


def get_frontend_url() -> str:
    return os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")


def get_environment_status() -> dict[str, bool]:
    """Return boolean availability of provider keys without exposing values."""
    auth_status = get_auth_provider_status()
    return {
        "tavily_configured": bool(os.getenv("TAVILY_API_KEY", "").strip()),
        "groq_configured": bool(os.getenv("GROQ_API_KEY", "").strip()),
        "openai_configured": bool(os.getenv("OPENAI_API_KEY", "").strip()),
        "mistral_configured": bool(os.getenv("MISTRAL_API_KEY", "").strip()),
        "smtp_configured": auth_status["otp"]["smtp_configured"],
        "google_oauth_configured": auth_status["oauth"]["google"],
        "github_oauth_configured": auth_status["oauth"]["github"],
    }


def get_logger(name: str = "researchflow") -> logging.Logger:
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler()
        formatter = logging.Formatter(
            "%(asctime)s | %(levelname)s | %(name)s | %(message)s"
        )
        handler.setFormatter(formatter)
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
    return logger
