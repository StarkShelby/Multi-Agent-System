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
    """Fetch relevant, described images for a research topic via Tavily."""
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
        elif isinstance(item, dict):
            url = str(item.get("url") or "").strip()
            title = str(item.get("title") or "").strip() or None
            description = str(item.get("description") or "").strip() or None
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
                "url": url,
                "title": title,
                "description": description,
            }
        )
        if len(cleaned) >= max_images:
            break

    return cleaned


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
