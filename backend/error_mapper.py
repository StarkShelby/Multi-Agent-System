"""Structured exception classification and safe error messaging."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional
import concurrent.futures

from backend.config import redact_secrets


class PipelineStageError(Exception):
    """Domain error raised for explicit stage validation failures."""

    def __init__(self, code: str, message: str, retryable: bool = True):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable


class MissingApiKeyError(PipelineStageError):
    def __init__(self, key_name: str):
        super().__init__(
            code="MISSING_API_KEY",
            message=(
                f"Server configuration is missing {key_name}. "
                "Please add it to your backend .env file and restart the server."
            ),
            retryable=False,
        )


class EmptySearchResultsError(PipelineStageError):
    def __init__(self):
        super().__init__(
            code="EMPTY_SEARCH_RESULTS",
            message=(
                "Web search returned no usable results for this topic. "
                "Try rephrasing your query or retrying."
            ),
            retryable=True,
        )


@dataclass(frozen=True)
class MappedError:
    code: str
    message: str
    retryable: bool
    stage: Optional[str] = None

    def to_dict(self) -> dict:
        return {
            "code": self.code,
            "message": self.message,
            "retryable": self.retryable,
            "stage": self.stage,
        }


_STAGE_LABELS = {
    "search": "Search Agent",
    "reader": "Reader Agent",
    "writer": "Writer Agent",
    "critic": "Critic Agent",
}


def map_stage_exception(
    exc: BaseException, stage: str, timeout_seconds: int = 120
) -> MappedError:
    """Convert any backend/provider exception into a safe, user-facing error."""
    label = _STAGE_LABELS.get(stage, stage.title())

    if isinstance(exc, PipelineStageError):
        return MappedError(
            code=exc.code,
            message=redact_secrets(exc.message),
            retryable=exc.retryable,
            stage=stage,
        )

    if isinstance(exc, (TimeoutError, concurrent.futures.TimeoutError)):
        return MappedError(
            code="STAGE_TIMEOUT",
            message=(
                f"{label} timed out after {timeout_seconds}s while waiting for a response. "
                "You can safely retry from this stage."
            ),
            retryable=True,
            stage=stage,
        )

    raw = redact_secrets(f"{type(exc).__name__}: {exc}").lower()

    if "tavily_api_key" in raw or "groq_api_key" in raw or "api key must be set" in raw or "api_key" in raw and "not set" in raw:
        return MappedError(
            code="MISSING_API_KEY",
            message=(
                f"{label} could not run because a required API key is missing on the server. "
                "Check your backend .env configuration."
            ),
            retryable=False,
            stage=stage,
        )

    if any(tok in raw for tok in ("401", "authenticationerror", "invalid api key", "invalid_api_key", "unauthorized", "forbidden")):
        return MappedError(
            code="INVALID_API_KEY",
            message=(
                f"{label} failed authentication with the upstream AI or search provider. "
                "Verify that your configured API keys are valid and active."
            ),
            retryable=False,
            stage=stage,
        )

    if any(tok in raw for tok in ("429", "ratelimit", "rate_limit", "rate limit", "too many requests", "tokens per minute", "quota")):
        return MappedError(
            code="RATE_LIMIT_EXCEEDED",
            message=(
                f"{label} hit the upstream model rate limit. "
                "Wait a few seconds and retry from this stage."
            ),
            retryable=True,
            stage=stage,
        )

    if any(tok in raw for tok in ("model_not_found", "model not found", "decommissioned", "does not exist", "connection refused", "connecterror", "ollama", "503", "service unavailable", "bad gateway", "502")):
        return MappedError(
            code="MODEL_UNAVAILABLE",
            message=(
                f"{label} could not reach an available AI model (primary and fallback providers failed). "
                "Check provider availability or retry shortly."
            ),
            retryable=True,
            stage=stage,
        )

    if "timeout" in raw or "timed out" in raw or "readtimeout" in raw:
        return MappedError(
            code="STAGE_TIMEOUT",
            message=(
                f"{label} request timed out communicating with an external service. "
                "You can retry from this stage."
            ),
            retryable=True,
            stage=stage,
        )

    if stage == "search" or "tavily" in raw:
        return MappedError(
            code="SEARCH_FAILED",
            message=(
                "Search Agent failed while querying web sources. "
                "Please check connectivity and retry."
            ),
            retryable=True,
            stage=stage,
        )

    if stage == "reader":
        return MappedError(
            code="SCRAPE_FAILED",
            message=(
                "Reader Agent failed to retrieve or process source webpage content. "
                "You can retry this stage or continue to the Writer Agent using Search results."
            ),
            retryable=True,
            stage=stage,
        )

    return MappedError(
        code="STAGE_EXECUTION_ERROR",
        message=(
            f"{label} encountered an unexpected processing error. "
            "Already completed stages were preserved—you can retry from this stage."
        ),
        retryable=True,
        stage=stage,
    )
