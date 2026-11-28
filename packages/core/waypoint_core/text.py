"""Title matching and the dedupe key, shared by the API (submissions) and the pipeline (merge), AGENTS.md § 7.3."""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime

from .timeutil import wib_date

TITLE_MATCH = 0.6
_ORG_NOISE = re.compile(r"\b(pt|tbk|cv|persero|universitas|university|the)\b\.?")


def unaccent(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))


def title_tokens(title: str) -> set[str]:
    """Lowercased, unaccented, punctuation and years removed."""
    t = unaccent(title.lower())
    t = re.sub(r"\b(19|20)\d{2}\b", " ", t)
    t = re.sub(r"[^\w\s]", " ", t)
    return {w for w in t.split() if w}


def jaccard(a: str, b: str) -> float:
    x, y = title_tokens(a), title_tokens(b)
    if not x or not y:
        return 0.0
    return len(x & y) / len(x | y)


def titles_match(a: str, b: str) -> bool:
    return jaccard(a, b) >= TITLE_MATCH


def organizer_normalized(organizer: str) -> str:
    t = unaccent(organizer.lower())
    t = _ORG_NOISE.sub(" ", t)
    t = re.sub(r"[^\w\s]", " ", t)
    return " ".join(t.split())


def dedupe_key(organizer: str, deadline: datetime, category: str) -> str:
    """lower(unaccent(organizer_normalized)) | deadline date in WIB | category."""
    return f"{organizer_normalized(organizer)}|{wib_date(deadline).isoformat()}|{category}"
