"""Asynchronous non-blocking pipeline runner with stage-level error & retry support."""

from __future__ import annotations

import asyncio
import concurrent.futures
import os
import threading
import time
from typing import Any, Callable, Optional

from langchain_core.callbacks import BaseCallbackHandler

from backend.config import (
    DEFAULT_STAGE_TIMEOUT_SECONDS,
    get_logger,
    redact_secrets,
)
from backend.database import ResearchDatabase, utc_now_iso
from backend.error_mapper import (
    EmptySearchResultsError,
    MissingApiKeyError,
    PipelineStageError,
    map_stage_exception,
)
from backend.parsers import STAGE_ORDER, parse_critic, parse_report

logger = get_logger("researchflow.runner")


class ModelInvocationLogger(BaseCallbackHandler):
    """Log the concrete chat model selected for a pipeline model invocation."""

    def __init__(self, session_id: str, stage: str) -> None:
        self.session_id = session_id
        self.stage = stage

    def on_chat_model_start(
        self,
        serialized: dict[str, Any],
        messages: list[list[Any]],
        **kwargs: Any,
    ) -> None:
        invocation_params = kwargs.get("invocation_params") or {}
        serialized_kwargs = serialized.get("kwargs") or {}
        model = (
            invocation_params.get("model")
            or invocation_params.get("model_name")
            or invocation_params.get("model_id")
            or serialized_kwargs.get("model")
            or serialized_kwargs.get("model_name")
            or "unknown"
        )
        model_id = serialized.get("id") or []
        provider = (
            ".".join(str(part) for part in model_id[:2])
            if isinstance(model_id, (list, tuple)) and len(model_id) >= 2
            else "unknown"
        )
        logger.info(
            "Session %s stage '%s' LLM invocation started | provider=%s | model=%s",
            self.session_id,
            self.stage,
            provider,
            model,
        )


class SessionEventBus:
    """Thread-safe pub/sub bridging sync pipeline workers to async SSE streams."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: dict[str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = {}

    def subscribe(
        self, session_id: str, loop: asyncio.AbstractEventLoop
    ) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=64)
        with self._lock:
            self._subscribers.setdefault(session_id, []).append((loop, queue))
        return queue

    def unsubscribe(self, session_id: str, queue: asyncio.Queue) -> None:
        with self._lock:
            subs = self._subscribers.get(session_id, [])
            self._subscribers[session_id] = [
                (lp, q) for lp, q in subs if q is not queue
            ]
            if not self._subscribers[session_id]:
                self._subscribers.pop(session_id, None)

    def publish(self, session_id: str, payload: dict[str, Any]) -> None:
        with self._lock:
            subs = list(self._subscribers.get(session_id, []))
        for loop, queue in subs:
            if loop.is_closed():
                continue

            def _put(q: asyncio.Queue = queue, data: dict[str, Any] = payload) -> None:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                try:
                    q.put_nowait(data)
                except asyncio.QueueFull:
                    pass

            loop.call_soon_threadsafe(_put)


def _extract_message_content(agent_response: Any) -> str:
    """Safely extract final message content from a LangGraph/LangChain agent response."""
    if isinstance(agent_response, dict) and agent_response.get("messages"):
        last = agent_response["messages"][-1]
        content = getattr(last, "content", last)
        if isinstance(content, list):
            parts = []
            for item in content:
                if isinstance(item, dict) and "text" in item:
                    parts.append(str(item["text"]))
                else:
                    parts.append(str(item))
            return "\n".join(parts).strip()
        return str(content or "").strip()
    if isinstance(agent_response, str):
        return agent_response.strip()
    return str(agent_response or "").strip()


class PipelineRunner:
    """Executes the 4-stage multi-agent research pipeline safely in background threads."""

    def __init__(self, db: ResearchDatabase) -> None:
        self.db = db
        self.event_bus = SessionEventBus()
        self._pipeline_pool = concurrent.futures.ThreadPoolExecutor(
            max_workers=4, thread_name_prefix="rf-pipeline"
        )
        self._stage_pool = concurrent.futures.ThreadPoolExecutor(
            max_workers=6, thread_name_prefix="rf-stage"
        )
        self._active_lock = threading.Lock()
        self._active_sessions: set[str] = set()

    def active_count(self) -> int:
        with self._active_lock:
            return len(self._active_sessions)

    def is_running(self, session_id: str) -> bool:
        with self._active_lock:
            return session_id in self._active_sessions

    def shutdown(self) -> None:
        self._pipeline_pool.shutdown(wait=False, cancel_futures=True)
        self._stage_pool.shutdown(wait=False, cancel_futures=True)

    def start_session(
        self, session_id: str, start_from_stage: str = "search"
    ) -> dict[str, Any]:
        if start_from_stage not in STAGE_ORDER:
            raise ValueError(f"Invalid stage: {start_from_stage}")

        with self._active_lock:
            if session_id in self._active_sessions:
                raise RuntimeError("SESSION_ALREADY_RUNNING")
            session = self.db.get_session(session_id)
            if not session:
                raise KeyError("SESSION_NOT_FOUND")
            self._prepare_session_for_run(session, start_from_stage)
            self._active_sessions.add(session_id)

        updated = self.db.save_session_state(session)
        self.event_bus.publish(session_id, updated)
        self._pipeline_pool.submit(
            self._execute_pipeline, session_id, start_from_stage
        )
        return updated

    def _prepare_session_for_run(
        self, session: dict[str, Any], start_from_stage: str
    ) -> None:
        start_idx = STAGE_ORDER.index(start_from_stage)
        results = session.setdefault("results", {})

        # Verify prerequisites when retrying mid-pipeline
        if start_from_stage == "reader" and not results.get("search_result"):
            raise ValueError("Cannot retry Reader Agent without completed Search results.")
        if start_from_stage == "writer" and not results.get("search_result"):
            raise ValueError("Cannot retry Writer Agent without completed Search results.")
        if start_from_stage == "critic" and not results.get("report"):
            raise ValueError("Cannot retry Critic Agent without a generated report.")

        session["status"] = "running"
        session["error"] = None
        session["failed_stage"] = None
        session["completed_at"] = None

        stages = session["stages"]
        for idx, stage in enumerate(STAGE_ORDER):
            if idx >= start_idx:
                stages[stage] = {
                    "name": stage,
                    "status": "waiting",
                    "started_at": None,
                    "completed_at": None,
                    "duration_ms": None,
                    "output": None,
                    "warning": None,
                    "error": None,
                }
                if stage == "search":
                    results["search_result"] = None
                elif stage == "reader":
                    results["reader_result"] = None
                elif stage == "writer":
                    results["report"] = None
                    results["parsed_report"] = None
                elif stage == "critic":
                    results["feedback"] = None
                    results["parsed_critic"] = None
                    session["critic_score"] = None

    def _run_with_timeout(self, fn: Callable[[], Any], timeout_seconds: int) -> Any:
        future = self._stage_pool.submit(fn)
        return future.result(timeout=timeout_seconds)

    def _execute_pipeline(self, session_id: str, start_from_stage: str) -> None:
        try:
            session = self.db.get_session(session_id)
            if not session:
                return

            topic = session["topic"]
            timeout_seconds = int(
                session.get("max_stage_timeout") or DEFAULT_STAGE_TIMEOUT_SECONDS
            )
            start_idx = STAGE_ORDER.index(start_from_stage)

            # Import existing core agents cleanly without modifying agents.py/tools.py
            for stage in STAGE_ORDER[start_idx:]:
                session = self._run_single_stage(
                    session, topic, stage, timeout_seconds
                )
                if session["stages"][stage]["status"] == "failed":
                    has_prior_success = any(
                        session["stages"][s]["status"] == "completed"
                        for s in STAGE_ORDER[: STAGE_ORDER.index(stage)]
                    )
                    session["status"] = (
                        "partial_failed" if has_prior_success else "failed"
                    )
                    session["failed_stage"] = stage
                    session["error"] = session["stages"][stage]["error"]
                    saved = self.db.save_session_state(session)
                    self.event_bus.publish(session_id, saved)
                    return

            session["status"] = "completed"
            session["completed_at"] = utc_now_iso()
            session["error"] = None
            session["failed_stage"] = None
            saved = self.db.save_session_state(session)
            self.event_bus.publish(session_id, saved)
        except Exception as exc:  # Defensive catch-all for unexpected worker errors
            logger.exception(
                "Unexpected pipeline failure for session %s: %s",
                session_id,
                redact_secrets(str(exc)),
            )
            session = self.db.get_session(session_id)
            if session:
                session["status"] = "failed"
                session["error"] = {
                    "code": "INTERNAL_PIPELINE_ERROR",
                    "message": "An unexpected internal error occurred while orchestrating the pipeline.",
                    "retryable": True,
                    "stage": session.get("failed_stage"),
                }
                saved = self.db.save_session_state(session)
                self.event_bus.publish(session_id, saved)
        finally:
            with self._active_lock:
                self._active_sessions.discard(session_id)

    def _run_single_stage(
        self,
        session: dict[str, Any],
        topic: str,
        stage: str,
        timeout_seconds: int,
    ) -> dict[str, Any]:
        stage_info = session["stages"][stage]
        stage_info["status"] = "running"
        stage_info["started_at"] = utc_now_iso()
        stage_info["completed_at"] = None
        stage_info["duration_ms"] = None
        stage_info["error"] = None
        stage_info["warning"] = None
        session = self.db.save_session_state(session)
        self.event_bus.publish(session["id"], session)
        stage_info = session["stages"][stage]

        t0 = time.monotonic()
        try:
            output, warning = self._invoke_stage(
                session["id"], stage, topic, session["results"], timeout_seconds
            )
            elapsed_ms = int((time.monotonic() - t0) * 1000)

            stage_info["status"] = "completed"
            stage_info["completed_at"] = utc_now_iso()
            stage_info["duration_ms"] = elapsed_ms
            stage_info["output"] = output
            stage_info["warning"] = warning

            results = session["results"]
            if stage == "search":
                results["search_result"] = output
                results["images"] = self._safe_fetch_images(topic, session["id"])
            elif stage == "reader":
                results["reader_result"] = output
            elif stage == "writer":
                results["report"] = output
                results["parsed_report"] = parse_report(output)
                results["images"] = self._place_images_in_report(
                    results.get("images") or [], output
                )
            elif stage == "critic":
                results["feedback"] = output
                parsed_critic = parse_critic(output)
                results["parsed_critic"] = parsed_critic
                session["critic_score"] = parsed_critic.get("score")

            session = self.db.save_session_state(session)
            self.event_bus.publish(session["id"], session)
            return session

        except Exception as exc:
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            mapped = map_stage_exception(exc, stage, timeout_seconds=timeout_seconds)
            logger.error(
                "Session %s stage '%s' failed [%s]: %s",
                session["id"],
                stage,
                mapped.code,
                redact_secrets(f"{type(exc).__name__}: {exc}"),
            )
            stage_info["status"] = "failed"
            stage_info["completed_at"] = utc_now_iso()
            stage_info["duration_ms"] = elapsed_ms
            stage_info["error"] = mapped.to_dict()
            session = self.db.save_session_state(session)
            return session

    def _safe_fetch_images(
        self, topic: str, session_id: str
    ) -> list[dict[str, Any]]:
        """Fetch relevant visual references for the topic without failing search."""
        logger.info(
            "Session %s image search started | provider=Tavily Search API | "
            "model=none | include_images=true",
            session_id,
        )
        try:
            import tools

            fetch_fn = getattr(tools, "fetch_topic_images", None)
            if not callable(fetch_fn):
                logger.info(
                    "Session %s image search skipped | provider=Tavily Search API | "
                    "reason=image search function unavailable",
                    session_id,
                )
                return []
            future = self._stage_pool.submit(fetch_fn, topic, 6)
            images = future.result(timeout=8)
            valid_images = images if isinstance(images, list) else []
            logger.info(
                "Session %s image search completed | provider=Tavily Search API | "
                "model=none | results=%d",
                session_id,
                len(valid_images),
            )
            return valid_images
        except Exception as exc:
            logger.info(
                "Session %s image search skipped | provider=Tavily Search API | "
                "model=none | reason=%s",
                session_id,
                redact_secrets(str(exc)),
            )
            return []

    def _place_images_in_report(
        self, images: list[dict[str, Any]], report: str
    ) -> list[dict[str, Any]]:
        """Optionally associate real visual metadata with matching headings."""
        try:
            import tools

            place_fn = getattr(tools, "place_images_for_report", None)
            if callable(place_fn):
                placed = place_fn(images, report)
                return placed if isinstance(placed, list) else images
        except Exception as exc:
            logger.info("Optional image placement skipped: %s", redact_secrets(str(exc)))
        return images

    def _invoke_stage(
        self,
        session_id: str,
        stage: str,
        topic: str,
        results: dict[str, Any],
        timeout_seconds: int,
    ) -> tuple[str, Optional[str]]:
        import agents  # Deferred import so missing env/import issues are caught per-stage

        route_getter = getattr(agents, "model_route_for_stage", None)
        model_route = (
            route_getter(stage)
            if callable(route_getter)
            else "not reported by agent configuration"
        )
        logger.info(
            "Session %s stage '%s' configured LLM route: %s",
            session_id,
            stage,
            model_route,
        )
        invoke_config = {
            "callbacks": [ModelInvocationLogger(session_id, stage)]
        }

        if stage == "search":
            if not os.getenv("TAVILY_API_KEY", "").strip():
                raise MissingApiKeyError("TAVILY_API_KEY")

            def _do_search() -> str:
                agent = agents.search_agent()
                res = agent.invoke(
                    {
                        "messages": [
                            (
                                "user",
                                f"find recent,reliable and detailed information about: {topic}",
                            )
                        ]
                    },
                    config=invoke_config,
                )
                return _extract_message_content(res)

            output = self._run_with_timeout(_do_search, timeout_seconds)
            if not output or not output.strip():
                raise EmptySearchResultsError()
            return output, None

        if stage == "reader":
            search_result = results.get("search_result") or ""
            if not search_result.strip():
                raise PipelineStageError(
                    "MISSING_SEARCH_RESULTS",
                    "Search results are required before running the Reader Agent.",
                    retryable=False,
                )

            def _do_reader() -> str:
                agent = agents.reader_agent()
                res = agent.invoke(
                    {
                        "messages": [
                            (
                                "user",
                                f"Based on the following search results about '{topic}', "
                                f"pick the most relevant URL and scrape it for deeper content.\n\n"
                                f"Search Results:\n{search_result[:800]}",
                            )
                        ]
                    },
                    config=invoke_config,
                )
                return _extract_message_content(res)

            output = self._run_with_timeout(_do_reader, timeout_seconds)
            if not output or not output.strip():
                raise PipelineStageError(
                    "EMPTY_SCRAPED_CONTENT",
                    "Reader Agent returned empty content from the selected source.",
                    retryable=True,
                )

            warning = None
            lower_out = output.lower()
            if "couldn't scrape the url" in lower_out or "could not scrape" in lower_out or "blocked" in lower_out:
                warning = (
                    "Source scraping was partially blocked or failed; "
                    "Writer Agent will rely primarily on verified Search Agent findings."
                )
            return output, warning

        if stage == "writer":
            search_result = results.get("search_result") or ""
            reader_result = results.get("reader_result") or (
                "(Detailed webpage scraping was skipped or unavailable; synthesize from Search Results above.)"
            )
            if not search_result.strip():
                raise PipelineStageError(
                    "MISSING_SEARCH_RESULTS",
                    "Cannot generate a report without Search Agent findings.",
                    retryable=False,
                )

            research_combined = (
                f"SEARCH RESULTS : \n {search_result} \n\n"
                f"DETAILED SCRAPED CONTENT : \n {reader_result}"
            )

            def _do_writer() -> str:
                res = agents.writer_chain.invoke(
                    {"topic": topic, "research": research_combined},
                    config=invoke_config,
                )
                return str(res or "").strip()

            output = self._run_with_timeout(_do_writer, timeout_seconds)
            if not output:
                raise PipelineStageError(
                    "EMPTY_REPORT",
                    "Writer Agent produced an empty report.",
                    retryable=True,
                )
            return output, None

        if stage == "critic":
            report = results.get("report") or ""
            if not report.strip():
                raise PipelineStageError(
                    "MISSING_REPORT",
                    "Cannot run Critic Agent without a generated report.",
                    retryable=False,
                )

            def _do_critic() -> str:
                res = agents.critic_chain.invoke(
                    {"report": report},
                    config=invoke_config,
                )
                return str(res or "").strip()

            output = self._run_with_timeout(_do_critic, timeout_seconds)
            if not output:
                raise PipelineStageError(
                    "EMPTY_CRITIQUE",
                    "Critic Agent returned empty evaluation feedback.",
                    retryable=True,
                )
            return output, None

        raise ValueError(f"Unknown stage: {stage}")
