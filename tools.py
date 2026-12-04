from langchain.tools import tool
from bs4 import BeautifulSoup
import requests
from tavily import TavilyClient
import os
from dotenv import load_dotenv
from rich import print
load_dotenv()

def _get_tavily_client() -> TavilyClient:
    api_key = os.getenv("TAVILY_API_KEY")
    if not api_key:
        raise RuntimeError("TAVILY_API_KEY is not set")
    return TavilyClient(api_key=api_key)


@tool
def web_search(query:str) -> str:
    """Search the web for recent and reliable information on a topic. Returns Titles,URLs and snippets """
    results = _get_tavily_client().search(query=query,max_results=5)

    out = []
    for r in results['results']:
        out.append(
            f"Title:{r['title']}\nURL:{r['url']}\nSnippet:{r['content'][:300]}\n"
        )
    return "\n---\n".join(out)
_EXCLUDED_IMAGE_PATTERNS = (
    ".svg",
    "favicon",
    "sprite",
    "pixel",
    "1x1",
    "logo",
    "avatar",
    "badge",
    "emoji",
)


def fetch_topic_images(query: str, max_images: int = 6) -> list[dict]:
    """Fetch optional, attributable topic visuals without blocking research."""
    results = _get_tavily_client().search(
        query=query,
        max_results=5,
        include_images=True,
        include_image_descriptions=True,
    )
    raw_images = results.get("images") or []
    seen: set[str] = set()
    cleaned: list[dict] = []

    for item in raw_images:
        if isinstance(item, str):
            url = item.strip()
            title = None
            description = None
            source_url = None
            source_name = None
        elif isinstance(item, dict):
            url = str(item.get("url") or "").strip()
            title = str(item.get("title") or "").strip() or None
            description = str(item.get("description") or "").strip() or None
            source_url = str(
                item.get("source_url") or item.get("source") or item.get("page_url") or ""
            ).strip() or None
            source_name = str(
                item.get("source_name") or item.get("provider") or item.get("domain") or ""
            ).strip() or None
        else:
            continue

        if not url.startswith(("http://", "https://")) or url in seen:
            continue
        lower = url.lower()
        if any(pat in lower for pat in _EXCLUDED_IMAGE_PATTERNS):
            continue

        seen.add(url)
        cleaned.append(
            {
                # Keep the historical `url` field for old clients while exposing
                # an explicit visual schema to the article reader.
                "url": url,
                "image_url": url,
                "title": title,
                "description": description,
                "alt_text": title or description,
                "caption": description or title,
                "source_url": source_url,
                "source_name": source_name,
                "related_section": None,
            }
        )
        if len(cleaned) >= max_images:
            break

    return cleaned


def place_images_for_report(images: list[dict], report: str) -> list[dict]:
    """Attach a visual to a matching report heading using only returned metadata.

    This is deliberately best-effort: unmatchable images stay unplaced instead of
    being presented as evidence for an unrelated section.
    """
    import re

    parts = re.split(r"^#{1,3}\s+(.+?)\s*$", report or "", flags=re.MULTILINE)
    if len(parts) < 3:
        return images

    stop_words = {"the", "and", "for", "with", "from", "into", "this", "that", "about", "key", "findings", "introduction", "conclusion", "sources"}
    normalized = []
    for index in range(1, len(parts), 2):
        heading, body = parts[index], parts[index + 1]
        if heading.lower().strip() in {"sources", "references", "citations"}:
            continue
        words = {
            word for word in re.findall(r"[a-z0-9]+", f"{heading} {body}".lower())
            if word not in stop_words
        }
        normalized.append((heading, words))

    placed = []
    for image in images:
        copy = dict(image)
        text = " ".join(str(copy.get(key) or "") for key in ("title", "description", "alt_text")).lower()
        words = set(re.findall(r"[a-z0-9]+", text))
        best_heading, score = None, 0
        for heading, heading_words in normalized:
            overlap = len(words & heading_words)
            if overlap > score:
                best_heading, score = heading, overlap
        copy["related_section"] = best_heading if score else None
        placed.append(copy)
    return placed


@tool
def scrape_url(url:str)->str:
    """Scrape and return clean text content from a give n url for deeper reading"""
    try:
        resp = requests.get(url,timeout=8,headers={"User-Agent":"Mozilla/5.0"})
        soup = BeautifulSoup(resp.text,"html.parser")
        for tag in soup(["script","style","nav","footer"]):
            tag.decompose()
        return soup.get_text(separator=" ",strip=True)[:3000]
    except Exception as e:
        return f"Couldn't scrape the URL:{str(e)}"
