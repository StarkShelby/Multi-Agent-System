"""Parsers for structured extraction of Writer reports and Critic feedback."""

from __future__ import annotations

import re
from typing import Optional

STAGE_ORDER = ("search", "reader", "writer", "critic")

_URL_RE = re.compile(r"https?://[^\s\)\]>\"'`]+")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^\s\)]+)\)")


def extract_urls(text: str) -> list[str]:
    """Extract unique HTTP(S) URLs in order of appearance."""
    if not text:
        return []
    seen: set[str] = set()
    urls: list[str] = []
    for match in _URL_RE.findall(text):
        cleaned = match.rstrip(".,;:!?*\"'")
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            urls.append(cleaned)
    return urls


def _split_report_sections(raw_report: str) -> dict[str, str]:
    """Split markdown/text report into recognized sections without altering content."""
    if not raw_report or not raw_report.strip():
        return {}

    section_patterns = {
        "introduction": re.compile(
            r"^(?:#{1,4}\s*|\*\*)?(?:introduction|overview|background)(?:\*\*)?:?\s*$",
            re.IGNORECASE,
        ),
        "key_findings": re.compile(
            r"^(?:#{1,4}\s*|\*\*)?(?:key\s+findings|findings|main\s+findings)(?:\*\*)?:?\s*$",
            re.IGNORECASE,
        ),
        "conclusion": re.compile(
            r"^(?:#{1,4}\s*|\*\*)?(?:conclusion|summary|closing\s+thoughts)(?:\*\*)?:?\s*$",
            re.IGNORECASE,
        ),
        "sources": re.compile(
            r"^(?:#{1,4}\s*|\*\*)?(?:sources|references|citations|urls)(?:\*\*)?:?\s*$",
            re.IGNORECASE,
        ),
    }

    sections: dict[str, list[str]] = {}
    current_key: Optional[str] = None

    for line in raw_report.splitlines():
        stripped = line.strip()
        matched_key: Optional[str] = None
        for key, pattern in section_patterns.items():
            if pattern.match(stripped):
                matched_key = key
                break
        if matched_key:
            current_key = matched_key
            sections.setdefault(current_key, [])
            continue

        # Also handle inline heading like "**Introduction:** Some text..."
        inline_matched = False
        for key, label in (
            ("introduction", "introduction"),
            ("key_findings", "key findings"),
            ("conclusion", "conclusion"),
            ("sources", "sources"),
        ):
            inline_re = re.compile(
                rf"^(?:#{{1,4}}\s*|\*\*)?{label}(?:\*\*)?\s*:\s+(.+)$",
                re.IGNORECASE,
            )
            m = inline_re.match(stripped)
            if m:
                current_key = key
                sections.setdefault(current_key, []).append(m.group(1).strip())
                inline_matched = True
                break

        if not inline_matched and current_key is not None:
            sections[current_key].append(line)

    return {k: "\n".join(v).strip() for k, v in sections.items() if "\n".join(v).strip()}


def _extract_sources(sources_text: str, raw_report: str) -> list[dict]:
    """Extract source objects from actual report text without inventing any."""
    target_text = sources_text or raw_report
    if not target_text:
        return []

    seen_urls: set[str] = set()
    sources: list[dict] = []

    # First capture markdown links [title](url)
    for title, url in _MD_LINK_RE.findall(target_text):
        cleaned = url.rstrip(".,;:!?*\"'")
        if cleaned and cleaned not in seen_urls:
            seen_urls.add(cleaned)
            sources.append({"title": title.strip(), "url": cleaned})

    # Then capture bare URLs line by line to preserve any adjacent label
    for line in target_text.splitlines():
        for raw_url in _URL_RE.findall(line):
            cleaned = raw_url.rstrip(".,;:!?*\"'")
            if not cleaned or cleaned in seen_urls:
                continue
            seen_urls.add(cleaned)
            # Extract optional prefix label on the same line
            prefix = line.split(raw_url)[0].strip(" -*•[]():")
            title = prefix if prefix and len(prefix) <= 140 else None
            sources.append({"title": title, "url": cleaned})

    return sources


def parse_report(raw_report: str) -> dict:
    """Parse Writer report into structured sections while preserving raw text."""
    if not raw_report or not raw_report.strip():
        return {
            "introduction": None,
            "key_findings": None,
            "conclusion": None,
            "sources": [],
            "raw": raw_report or "",
        }

    sections = _split_report_sections(raw_report)
    sources = _extract_sources(sections.get("sources", ""), raw_report)

    return {
        "introduction": sections.get("introduction"),
        "key_findings": sections.get("key_findings"),
        "conclusion": sections.get("conclusion"),
        "sources": sources,
        "raw": raw_report,
    }


def _extract_bullets(block: str) -> list[str]:
    items: list[str] = []
    for line in block.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        cleaned = re.sub(r"^(?:[-*•]|\d+[.)])\s+", "", stripped).strip()
        if cleaned:
            items.append(cleaned)
    return items


def parse_critic(raw_feedback: str) -> dict:
    """Parse Critic feedback into score, strengths, areas_to_improve, and verdict."""
    if not raw_feedback or not raw_feedback.strip():
        return {
            "score": None,
            "max_score": 10,
            "strengths": [],
            "areas_to_improve": [],
            "verdict": None,
            "raw": raw_feedback or "",
        }

    score: Optional[float] = None
    max_score = 10
    score_match = re.search(
        r"score\s*[:\-]\s*([0-9]+(?:\.[0-9]+)?)\s*(?:/\s*([0-9]+))?",
        raw_feedback,
        re.IGNORECASE,
    )
    if score_match:
        try:
            score = float(score_match.group(1))
            if score_match.group(2):
                max_score = int(score_match.group(2))
        except ValueError:
            score = None

    strengths_match = re.search(
        r"strengths\s*:\s*(.*?)(?=\n\s*(?:areas?\s+to\s+improve|weaknesses|one[\s\-]+line\s+verdict|verdict)\s*:|\Z)",
        raw_feedback,
        re.IGNORECASE | re.DOTALL,
    )
    improvements_match = re.search(
        r"(?:areas?\s+to\s+improve|weaknesses)\s*:\s*(.*?)(?=\n\s*(?:one[\s\-]+line\s+verdict|verdict)\s*:|\Z)",
        raw_feedback,
        re.IGNORECASE | re.DOTALL,
    )
    verdict_match = re.search(
        r"(?:one[\s\-]+line\s+verdict|final\s+verdict|verdict)\s*:\s*(.+)",
        raw_feedback,
        re.IGNORECASE | re.DOTALL,
    )

    strengths = _extract_bullets(strengths_match.group(1)) if strengths_match else []
    areas_to_improve = (
        _extract_bullets(improvements_match.group(1)) if improvements_match else []
    )
    verdict = None
    if verdict_match:
        verdict = " ".join(
            line.strip() for line in verdict_match.group(1).splitlines() if line.strip()
        )

    return {
        "score": score,
        "max_score": max_score,
        "strengths": strengths,
        "areas_to_improve": areas_to_improve,
        "verdict": verdict,
        "raw": raw_feedback,
    }
