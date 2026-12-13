"""Automated tests for ResearchFlow auth, user isolation, images, API, and error handling."""

from __future__ import annotations

import logging
import sys
import time
from types import SimpleNamespace
from pathlib import Path

from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.auth import create_access_token, decode_access_token
from backend.config import get_auth_provider_status, redact_secrets
from backend.database import ResearchDatabase
from backend.error_mapper import map_stage_exception
from backend.main import create_app
from backend.otp_oauth import deliver_otp_email
from backend.parsers import parse_critic, parse_report
from backend.runner import PipelineRunner


SAMPLE_SEARCH_OUTPUT = (
    "Title: Quantum Computing Progress 2026\n"
    "URL: https://example.com/quantum-2026\n"
    "Snippet: Major milestones in error-corrected logical qubits.\n"
    "---\n"
    "Title: Fault Tolerant Architectures\n"
    "URL: https://research.org/fault-tolerant\n"
    "Snippet: Surface codes and LDPC codes show dramatic gains."
)

SAMPLE_READER_OUTPUT = (
    "Extracted deep analysis from https://example.com/quantum-2026: "
    "Researchers demonstrated sub-threshold surface code error correction."
)

SAMPLE_IMAGES = [
    {
        "url": "https://example.com/images/quantum-chip.jpg",
        "title": "Superconducting Qubit Processor",
        "description": "Cryogenic dilution refrigerator hosting quantum processor.",
    }
]

SAMPLE_REPORT = """## Introduction
Quantum computing has moved from noisy prototypes toward fault-tolerant logical qubits.

## Key Findings
- Logical qubit lifetimes exceeded physical qubit coherence times in 2026 experiments.
- Quantum LDPC codes lowered physical-to-logical qubit overhead significantly.
- Cryogenic control electronics reduced wiring bottlenecks inside dilution refrigerators.

## Conclusion
Error-corrected quantum systems are transitioning from theoretical roadmaps to practical testbeds.

## Sources
- [Quantum Computing Progress 2026](https://example.com/quantum-2026)
- https://research.org/fault-tolerant
"""

SAMPLE_CRITIC = """Score: 8.5/10

Strengths:
- Clear logical progression from introduction to technical findings.
- Grounded in specific error-correction mechanisms and cited sources.

Areas to Improve:
- Include quantitative benchmark numbers for gate error rates.
- Compare competing hardware modalities such as trapped ions and neutral atoms.

One line verdict:
Well-structured, accurate synthesis that would benefit from deeper quantitative comparisons.
"""


def _auth_header(client: TestClient, name: str, email: str, password: str = "StrongPass123!") -> dict[str, str]:
    resp = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": password},
    )
    assert resp.status_code == 201
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _wait_for_terminal(client: TestClient, session_id: str, headers: dict, timeout: float = 5.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        resp = client.get(f"/api/research/{session_id}", headers=headers)
        assert resp.status_code == 200
        data = resp.json()
        if data["status"] in ("completed", "partial_failed", "failed"):
            return data
        time.sleep(0.05)
    raise AssertionError("Session did not reach terminal state in time")


def test_parsers_extract_sections_and_critic():
    parsed_rep = parse_report(SAMPLE_REPORT)
    assert "fault-tolerant logical qubits" in parsed_rep["introduction"]
    assert "LDPC codes" in parsed_rep["key_findings"]
    assert "practical testbeds" in parsed_rep["conclusion"]
    assert len(parsed_rep["sources"]) == 2
    assert parsed_rep["sources"][0]["url"] == "https://example.com/quantum-2026"
    assert parsed_rep["sources"][1]["url"] == "https://research.org/fault-tolerant"

    parsed_crit = parse_critic(SAMPLE_CRITIC)
    assert parsed_crit["score"] == 8.5
    assert parsed_crit["max_score"] == 10
    assert len(parsed_crit["strengths"]) == 2
    assert len(parsed_crit["areas_to_improve"]) == 2
    assert "Well-structured" in parsed_crit["verdict"]


def test_secret_redaction_and_error_mapping(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "gsk_supersecretvalue12345")
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-secretvalue67890")

    msg = "Error using key gsk_supersecretvalue12345 and tvly-secretvalue67890"
    redacted = redact_secrets(msg)
    assert "gsk_supersecretvalue12345" not in redacted
    assert "tvly-secretvalue67890" not in redacted

    rate_err = map_stage_exception(
        RuntimeError("429 RateLimitError tokens per minute gsk_supersecretvalue12345"),
        "writer",
    )
    assert rate_err.code == "RATE_LIMIT_EXCEEDED"
    assert rate_err.retryable is True
    assert "gsk_supersecretvalue12345" not in rate_err.message

    auth_err = map_stage_exception(
        RuntimeError("401 AuthenticationError invalid_api_key"), "search"
    )
    assert auth_err.code == "INVALID_API_KEY"
    assert auth_err.retryable is False

    timeout_err = map_stage_exception(TimeoutError(), "reader", timeout_seconds=30)
    assert timeout_err.code == "STAGE_TIMEOUT"
    assert "30s" in timeout_err.message


def test_otp_email_uses_brevo_smtp_environment_names(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp-relay.brevo.com")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USERNAME", "brevo-login@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "smtp-password")
    monkeypatch.setenv("SMTP_FROM_EMAIL", "verified@example.com")
    monkeypatch.delenv("SMTP_USER", raising=False)
    monkeypatch.delenv("SMTP_FROM", raising=False)

    sent_messages = []
    login_calls = []

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            assert host == "smtp-relay.brevo.com"
            assert port == 587
            assert timeout == 12

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def ehlo(self):
            pass

        def has_extn(self, extension):
            return extension == "STARTTLS"

        def starttls(self):
            pass

        def login(self, username, password):
            login_calls.append((username, password))

        def send_message(self, message):
            sent_messages.append(message)

    monkeypatch.setattr("backend.otp_oauth.smtplib.SMTP", FakeSMTP)

    assert get_auth_provider_status()["otp"]["delivery"] == "email"
    assert deliver_otp_email("recipient@example.com", "123456", "Ada") == "email"
    assert login_calls == [("brevo-login@example.com", "smtp-password")]
    assert len(sent_messages) == 1
    assert sent_messages[0]["From"] == "verified@example.com"
    assert sent_messages[0]["To"] == "recipient@example.com"
    assert "123456" in sent_messages[0].get_content()


def test_jwt_lifecycle_and_auth_endpoints(tmp_path):
    token = create_access_token("user-1", "a@example.com", expires_in=60, secret="s" * 40)
    claims = decode_access_token(token, secret="s" * 40)
    assert claims["sub"] == "user-1"
    assert decode_access_token(token, secret="wrong" * 10) is None
    expired = create_access_token("user-1", "a@example.com", expires_in=-5, secret="s" * 40)
    assert decode_access_token(expired, secret="s" * 40) is None

    db = ResearchDatabase(tmp_path / "auth.db")
    runner = PipelineRunner(db)
    app = create_app(database=db, pipeline_runner=runner)

    with TestClient(app) as client:
        # Protected route requires auth
        assert client.get("/api/research").status_code == 401

        # Register
        reg = client.post(
            "/api/auth/register",
            json={"name": "Alice", "email": "alice@example.com", "password": "Password123!"},
        )
        assert reg.status_code == 201
        token_a = reg.json()["access_token"]
        assert reg.json()["user"]["email"] == "alice@example.com"

        # Duplicate email rejected
        dup = client.post(
            "/api/auth/register",
            json={"name": "Alice 2", "email": "ALICE@example.com", "password": "Password123!"},
        )
        assert dup.status_code == 409
        assert dup.json()["error"]["code"] == "EMAIL_ALREADY_REGISTERED"

        # Invalid login rejected
        bad_login = client.post(
            "/api/auth/login",
            json={"email": "alice@example.com", "password": "WrongPassword"},
        )
        assert bad_login.status_code == 401

        # Valid login + /me
        good_login = client.post(
            "/api/auth/login",
            json={"email": "alice@example.com", "password": "Password123!"},
        )
        assert good_login.status_code == 200
        me = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {token_a}"},
        )
        assert me.status_code == 200
        assert me.json()["user"]["name"] == "Alice"


def test_api_validation_and_health(tmp_path):
    db = ResearchDatabase(tmp_path / "test.db")
    runner = PipelineRunner(db)
    app = create_app(database=db, pipeline_runner=runner)

    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        body = health.json()
        assert body["status"] == "ok"
        assert body["database"] == "connected"

        headers = _auth_header(client, "Tester", "tester@example.com")

        empty = client.post("/api/research", json={"topic": "   "}, headers=headers)
        assert empty.status_code == 422
        assert empty.json()["error"]["code"] == "VALIDATION_ERROR"

        too_long = client.post(
            "/api/research", json={"topic": "x" * 2001}, headers=headers
        )
        assert too_long.status_code == 422

        missing = client.get("/api/research/non-existent-id", headers=headers)
        assert missing.status_code == 404
        assert missing.json()["error"]["code"] == "SESSION_NOT_FOUND"


def test_full_pipeline_images_user_isolation_and_delete(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="researchflow.runner")
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-test-key-for-unit-test")

    class FakeAgent:
        def __init__(self, reply: str):
            self.reply = reply

        def invoke(self, _payload, config=None):
            for callback in (config or {}).get("callbacks", []):
                callback.on_chat_model_start(
                    {"id": ["test_provider", "FakeChatModel"], "kwargs": {}},
                    [],
                    invocation_params={"model": "test-model"},
                )
            return {"messages": [SimpleNamespace(content=self.reply)]}

    class FakeChain:
        def __init__(self, reply: str):
            self.reply = reply

        def invoke(self, _payload, config=None):
            for callback in (config or {}).get("callbacks", []):
                callback.on_chat_model_start(
                    {"id": ["test_provider", "FakeChatModel"], "kwargs": {}},
                    [],
                    invocation_params={"model": "test-model"},
                )
            return self.reply

    fake_agents = SimpleNamespace(
        search_agent=lambda: FakeAgent(SAMPLE_SEARCH_OUTPUT),
        reader_agent=lambda: FakeAgent(SAMPLE_READER_OUTPUT),
        writer_chain=FakeChain(SAMPLE_REPORT),
        critic_chain=FakeChain(SAMPLE_CRITIC),
        model_route_for_stage=lambda stage: f"test-route:{stage}",
    )
    fake_tools = SimpleNamespace(fetch_topic_images=lambda _q, _m=6: SAMPLE_IMAGES)
    monkeypatch.setitem(sys.modules, "agents", fake_agents)
    monkeypatch.setitem(sys.modules, "tools", fake_tools)

    db = ResearchDatabase(tmp_path / "full.db")
    runner = PipelineRunner(db)
    app = create_app(database=db, pipeline_runner=runner)

    with TestClient(app) as client:
        alice_headers = _auth_header(client, "Alice", "alice@example.com")
        bob_headers = _auth_header(client, "Bob", "bob@example.com")

        created = client.post(
            "/api/research",
            json={"topic": "Quantum error correction breakthroughs"},
            headers=alice_headers,
        )
        assert created.status_code == 202
        session_id = created.json()["id"]

        final = _wait_for_terminal(client, session_id, alice_headers)
        assert final["status"] == "completed"
        assert final["critic_score"] == 8.5
        assert final["results"]["report"] == SAMPLE_REPORT.strip()
        assert final["results"]["images"] == SAMPLE_IMAGES
        assert "stage 'writer' configured LLM route: test-route:writer" in caplog.text
        assert "stage 'writer' LLM invocation started" in caplog.text
        assert "provider=test_provider | model=test-model" in caplog.text
        assert "image search completed | provider=Tavily Search API | model=none" in caplog.text

        # Bob cannot view, bookmark, or delete Alice's session
        assert client.get(f"/api/research/{session_id}", headers=bob_headers).status_code == 404
        assert client.get("/api/research", headers=bob_headers).json()["total"] == 0
        assert (
            client.patch(
                f"/api/research/{session_id}",
                json={"is_saved": True},
                headers=bob_headers,
            ).status_code
            == 404
        )
        assert client.delete(f"/api/research/{session_id}", headers=bob_headers).status_code == 404

        # Alice can save & list
        saved_resp = client.patch(
            f"/api/research/{session_id}",
            json={"is_saved": True},
            headers=alice_headers,
        )
        assert saved_resp.status_code == 200
        assert saved_resp.json()["is_saved"] is True

        listing = client.get("/api/research?saved_only=true", headers=alice_headers)
        assert listing.status_code == 200
        payload = listing.json()
        assert payload["total"] == 1
        assert payload["stats"]["average_critic_score"] == 8.5

        # Alice can delete
        deleted = client.delete(f"/api/research/{session_id}", headers=alice_headers)
        assert deleted.status_code == 200
        assert client.get(f"/api/research/{session_id}", headers=alice_headers).status_code == 404


def test_partial_failure_and_stage_retry_preserves_completed_stages(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-test-key-for-unit-test")

    state = {"writer_should_fail": True, "search_calls": 0}

    class FakeAgent:
        def __init__(self, reply: str, count_search: bool = False):
            self.reply = reply
            self.count_search = count_search

        def invoke(self, _payload, config=None):
            if self.count_search:
                state["search_calls"] += 1
            return {"messages": [SimpleNamespace(content=self.reply)]}

    class FlakyWriterChain:
        def invoke(self, _payload, config=None):
            if state["writer_should_fail"]:
                raise RuntimeError("429 RateLimitError: Groq quota reached")
            return SAMPLE_REPORT

    class FakeCriticChain:
        def invoke(self, _payload, config=None):
            return SAMPLE_CRITIC

    fake_agents = SimpleNamespace(
        search_agent=lambda: FakeAgent(SAMPLE_SEARCH_OUTPUT, count_search=True),
        reader_agent=lambda: FakeAgent(SAMPLE_READER_OUTPUT),
        writer_chain=FlakyWriterChain(),
        critic_chain=FakeCriticChain(),
        model_route_for_stage=lambda stage: f"test-route:{stage}",
    )
    monkeypatch.setitem(sys.modules, "agents", fake_agents)

    db = ResearchDatabase(tmp_path / "retry.db")
    runner = PipelineRunner(db)
    app = create_app(database=db, pipeline_runner=runner)

    with TestClient(app) as client:
        headers = _auth_header(client, "Retry User", "retry@example.com")
        created = client.post(
            "/api/research",
            json={"topic": "Resilient multi-agent workflows"},
            headers=headers,
        )
        session_id = created.json()["id"]
        partial = _wait_for_terminal(client, session_id, headers)

        assert partial["status"] == "partial_failed"
        assert partial["failed_stage"] == "writer"
        assert partial["error"]["code"] == "RATE_LIMIT_EXCEEDED"
        assert partial["stages"]["search"]["status"] == "completed"
        assert partial["stages"]["reader"]["status"] == "completed"
        assert partial["stages"]["writer"]["status"] == "failed"
        assert state["search_calls"] == 1

        state["writer_should_fail"] = False
        retried = client.post(
            f"/api/research/{session_id}/retry", json={}, headers=headers
        )
        assert retried.status_code == 202

        completed = _wait_for_terminal(client, session_id, headers)
        assert completed["status"] == "completed"
        assert state["search_calls"] == 1
        assert completed["results"]["report"] == SAMPLE_REPORT.strip()
        assert completed["critic_score"] == 8.5


def test_interrupted_session_recovery_on_startup(tmp_path):
    db = ResearchDatabase(tmp_path / "recover.db")
    db.init_db()
    session = db.create_session("Interrupted topic")
    session["status"] = "running"
    session["stages"]["search"]["status"] = "completed"
    session["stages"]["search"]["output"] = "cached search"
    session["results"]["search_result"] = "cached search"
    session["stages"]["reader"]["status"] = "running"
    db.save_session_state(session)

    recovered = db.recover_interrupted_sessions()
    assert recovered == 1

    loaded = db.get_session(session["id"])
    assert loaded["status"] == "partial_failed"
    assert loaded["failed_stage"] == "reader"
    assert loaded["stages"]["search"]["status"] == "completed"
    assert loaded["stages"]["reader"]["status"] == "failed"
    assert loaded["stages"]["reader"]["error"]["code"] == "SERVER_INTERRUPTED"
