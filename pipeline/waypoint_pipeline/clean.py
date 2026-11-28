"""Page text for extraction and detail links from listing pages."""

from __future__ import annotations

import hashlib
import re
from urllib.parse import urljoin, urlparse, urlunparse

import trafilatura
from selectolax.lexbor import LexborHTMLParser as HTMLParser

MAX_TEXT = 60_000
MAX_DETAIL_LINKS = 12
SKIP_PATH = re.compile(
    r"(login|register|daftar-akun|signin|signup|wp-admin|/tag/|/category/|/author/|/page/\d+|contact|kontak|about|tentang|profil|faq|privacy|"
    r"galeri|gallery|verifikasi|sertifikat|\.(pdf|jpe?g|png|zip|docx?)$)",
    re.I,
)


def page_text(html: str) -> str:
    """Main text without navigation or links; plain text only (rendered as text, never HTML)."""
    text = trafilatura.extract(html, include_links=False, include_images=False, include_comments=False, favor_recall=True) or ""
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:MAX_TEXT]


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _canonical(url: str) -> str:
    """Drops the fragment and lowercases the host; the path keeps its trailing slash (avoids a redirect per page)."""
    p = urlparse(url)
    return urlunparse((p.scheme, p.netloc.lower(), p.path or "/", "", p.query, ""))


def detail_links(html: str, base_url: str, allowed_hosts: frozenset[str]) -> list[str]:
    """Links from a listing page to detail pages on the same allowed hosts, in page order, deduplicated."""
    tree = HTMLParser(html)
    for junk in tree.css("nav, header, footer, aside, script, style, form"):
        junk.decompose()
    base = _canonical(base_url).rstrip("/")
    found: list[str] = []
    keys: set[str] = set()
    for a in tree.css("a[href]"):
        href = (a.attributes.get("href") or "").strip()
        label = " ".join((a.text() or "").split())
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")) or len(label) < 12:
            continue
        url = _canonical(urljoin(base_url, href))
        p = urlparse(url)
        key = url.rstrip("/")
        if (p.hostname or "") not in allowed_hosts or SKIP_PATH.search(p.path) or key == base or key in keys:
            continue
        keys.add(key)
        found.append(url)

    # Listing pages link to many items under one path (/lowongankerja/a, /lowongankerja/b): those come first.
    def folder(u: str) -> str:
        parts = [x for x in urlparse(u).path.split("/") if x]
        return parts[0] if len(parts) > 1 else ""

    counts: dict[str, int] = {}
    for u in found:
        counts[folder(u)] = counts.get(folder(u), 0) + 1
    ranked = sorted(found, key=lambda u: 0 if folder(u) and counts[folder(u)] >= 2 else 1)
    return ranked[:MAX_DETAIL_LINKS]
