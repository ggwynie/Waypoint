"""L1 rules and L2 grounding for one extraction (§ 7.4). Model output is untrusted: nothing here executes it, and stored
links come from the crawler, never from the model (§ 12.10)."""

from __future__ import annotations

import contextlib
import csv
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from waypoint_core.enums import Category, OpportunityMode
from waypoint_core.timeutil import end_of_day_wib

TOPICS = frozenset(
    {
        "software",
        "data",
        "cyber_security",
        "ai",
        "ui_ux",
        "research",
        "marketing",
        "finance",
        "design",
        "public_policy",
        "accounting",
        "entrepreneurship",
    }
)
SKILLS = frozenset({"javascript", "python", "sql", "figma", "excel", "canva", "public_speaking", "networking", "copywriting"})
SYNONYMS = Path(__file__).resolve().parents[2] / "db" / "seeds" / "major_synonyms.csv"

MONTHS = {
    **dict.fromkeys(("jan", "january", "januari"), 1),
    **dict.fromkeys(("feb", "february", "februari", "peb", "pebruari"), 2),
    **dict.fromkeys(("mar", "march", "maret"), 3),
    **dict.fromkeys(("apr", "april"), 4),
    **dict.fromkeys(("may", "mei"), 5),
    **dict.fromkeys(("jun", "june", "juni"), 6),
    **dict.fromkeys(("jul", "july", "juli"), 7),
    **dict.fromkeys(("aug", "august", "agu", "agt", "agustus"), 8),
    **dict.fromkeys(("sep", "sept", "september"), 9),
    **dict.fromkeys(("oct", "october", "okt", "oktober"), 10),
    **dict.fromkeys(("nov", "november", "nop", "nopember"), 11),
    **dict.fromkeys(("dec", "december", "des", "desember"), 12),
}


@dataclass
class Issue:
    layer: str
    field: str
    code: str
    detail: str

    def as_dict(self) -> dict[str, str]:
        return {"layer": self.layer, "field": self.field, "code": self.code, "detail": self.detail}


@dataclass
class Item:
    title: str
    category: Category
    organizer: str
    mode: OpportunityMode
    deadline: datetime
    starts_at: datetime | None
    ends_at: datetime | None
    summary: str
    requirements: str | None
    fee: str | None
    venue_text: str | None
    city_text: str | None
    eligible_major_ids: list[int] | None
    min_semester: int
    topic_tags: list[str]
    required_skill_tags: list[str]
    evidence: dict[str, str]
    district_code: str | None = None
    lat: float | None = None
    lng: float | None = None
    issues: list[Issue] = field(default_factory=list)

    @property
    def needs_review(self) -> bool:
        return bool(self.issues)


def _iso(value: Any) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value.strip())
    except ValueError:
        return None


def dates_in(text: str) -> set[date]:
    """Full dates in English or Indonesian text: 5 Desember 2026, Dec 5, 2026, 2026-12-05, 05/12/2026."""
    out: set[date] = set()
    t = text.lower()

    def add(y: int, m: int, d: int) -> None:
        with contextlib.suppress(ValueError):  # 30 February and friends are not dates
            out.add(date(y, m, d))

    for d, mon, y in re.findall(r"\b(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{4})\b", t):
        if mon in MONTHS:
            add(int(y), MONTHS[mon], int(d))
    for mon, d, y in re.findall(r"\b([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\b", t):
        if mon in MONTHS:
            add(int(y), MONTHS[mon], int(d))
    for y, m, d in re.findall(r"\b(\d{4})-(\d{2})-(\d{2})\b", t):
        add(int(y), int(m), int(d))
    for d, m, y in re.findall(r"\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b", t):
        add(int(y), int(m), int(d))
    return out


def normalize(text: str) -> str:
    return " ".join(text.lower().split())


District = tuple[str, str, float, float]  # name, city_name, lat, lng


def _has_word(hay: str, phrase: str) -> bool:
    return bool(phrase) and re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", hay) is not None


def match_district(hay: str, districts: dict[str, District]) -> tuple[str, float, float] | None:
    """Kecamatan names repeat across Indonesia, so a name alone is trusted only when it is unique.
    1) name and its city both appear (longest name wins); 2) a unique name of 6+ letters appears; else None."""
    found = [(code, d) for code, d in districts.items() if _has_word(hay, normalize(d[0]))]
    if not found:
        return None
    with_city = [
        (code, d) for code, d in found if _has_word(hay, normalize(re.sub(r"^(kota|kabupaten)\s+", "", d[1], flags=re.I)))
    ]
    if with_city:
        code, d = max(with_city, key=lambda x: len(x[1][0]))
        return code, d[2], d[3]
    counts: dict[str, int] = {}
    for d in districts.values():
        counts[normalize(d[0])] = counts.get(normalize(d[0]), 0) + 1
    unique = [(code, d) for code, d in found if counts[normalize(d[0])] == 1 and len(d[0]) >= 6]
    if len(unique) == 1:
        code, d = unique[0]
        return code, d[2], d[3]
    return None


def load_synonyms(major_ids_by_slug: dict[str, int]) -> dict[str, int]:
    with SYNONYMS.open(encoding="utf-8", newline="") as f:
        return {normalize(r["text"]): major_ids_by_slug[r["major_slug"]] for r in csv.DictReader(f) if r["major_slug"] in major_ids_by_slug}


def _clip(value: Any, limit: int) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    s = " ".join(value.split())
    return s if len(s) <= limit else s[: limit - 1].rsplit(" ", 1)[0] + "…"


def check_item(
    raw: dict[str, Any],
    clean_text: str,
    now: datetime,
    allowed_hosts: frozenset[str],
    synonyms: dict[str, int],
    districts: dict[str, District],
) -> tuple[Item | None, list[Issue]]:
    """Returns (item, issues). item None means L1 rejected it; otherwise issues are reasons for review."""
    errs: list[Issue] = []

    def l1(field_name: str, code: str, detail: str) -> None:
        errs.append(Issue("L1", field_name, code, detail))

    title = _clip(raw.get("title"), 160)
    organizer = _clip(raw.get("organizer"), 160)
    if not title or len(title) < 3:
        l1("title", "missing", "title is required")
    if not organizer:
        l1("organizer", "missing", "organizer is required")
    try:
        category = Category(raw.get("category"))
    except ValueError:
        l1("category", "invalid", f"unknown category {str(raw.get('category'))[:30]}")
        category = Category.seminar
    try:
        mode = OpportunityMode(raw.get("mode") or "onsite")
    except ValueError:
        l1("mode", "invalid", "unknown mode")
        mode = OpportunityMode.onsite
    day = _iso(raw.get("registration_deadline"))
    deadline = end_of_day_wib(day) if day else None
    if deadline is None:
        l1("registration_deadline", "missing", "no real deadline date")
    elif not (now < deadline <= now + timedelta(days=365)):
        l1("registration_deadline", "out_of_range", "deadline must be in the future and within a year")
    starts, ends = _iso(raw.get("starts_on")), _iso(raw.get("ends_on"))
    if (raw.get("starts_on") and starts is None) or (raw.get("ends_on") and ends is None):
        l1("starts_on", "invalid", "event dates are not real dates")
    if starts and ends and ends < starts:
        l1("ends_on", "invalid", "event ends before it starts")
    topics = [t for t in (raw.get("topic_tags") or []) if isinstance(t, str)]
    skills = [t for t in (raw.get("required_skill_tags") or []) if isinstance(t, str)]
    if any(t not in TOPICS for t in topics) or any(t not in SKILLS for t in skills):
        l1("tags", "unknown_tag", "tags must be existing slugs")
    url = raw.get("detail_url")
    if url and (
        not isinstance(url, str) or urlparse(url).scheme not in ("http", "https") or (urlparse(url).hostname or "") not in allowed_hosts
    ):
        l1("detail_url", "host_not_allowed", "link outside the source's allowed hosts")
    ms = raw.get("min_semester")
    if ms is not None and (not isinstance(ms, int) or not 1 <= ms <= 14):
        l1("min_semester", "invalid", "semester must be 1 to 14")
    if errs:
        return None, errs

    assert title and organizer and deadline
    issues: list[Issue] = []
    ev = raw.get("evidence") if isinstance(raw.get("evidence"), dict) else {}
    evidence = {k: v for k, v in ev.items() if k in ("title", "registration_deadline", "organizer") and isinstance(v, str)}  # type: ignore[union-attr]
    page = normalize(clean_text)
    for key in ("title", "registration_deadline", "organizer"):
        quote = evidence.get(key, "")
        if not quote or normalize(quote) not in page:
            issues.append(Issue("L2", key, "l2_failed", "evidence quote not found on the page"))
    if evidence.get("registration_deadline") and day not in dates_in(evidence["registration_deadline"]):
        issues.append(Issue("L2", "registration_deadline", "l2_failed", "deadline quote does not contain the date"))

    names = [normalize(n) for n in (raw.get("eligible_majors_text") or []) if isinstance(n, str) and n.strip()]
    major_ids: list[int] | None = None
    if names:
        mapped = [synonyms.get(n) for n in names]
        if all(m is not None for m in mapped):
            major_ids = sorted({m for m in mapped if m is not None})
        else:
            issues.append(
                Issue("L1", "eligible_majors_text", "major_unmapped", "a major name is not in major_synonyms.csv; open to all for now")
            )

    district, lat, lng = None, None, None
    city = _clip(raw.get("city_text"), 120)
    if mode is not OpportunityMode.online:
        hay = normalize(" ".join(x for x in (city, _clip(raw.get("venue_text"), 200)) if x))
        hit = match_district(hay, districts)
        if hit:
            district, lat, lng = hit
        else:
            issues.append(Issue("L1", "city_text", "city_unmapped", "no district matched; needs a location"))

    item = Item(
        title=title,
        category=category,
        organizer=organizer,
        mode=mode,
        deadline=deadline,
        starts_at=end_of_day_wib(starts) - timedelta(hours=23, minutes=59, seconds=59) if starts else None,
        ends_at=end_of_day_wib(ends) if ends else None,
        summary=_clip(raw.get("summary"), 400) or "",
        requirements=_clip(raw.get("requirements"), 600),
        fee=_clip(raw.get("fee"), 100) if isinstance(raw.get("fee"), str) and len(raw["fee"]) <= 100 else None,
        venue_text=_clip(raw.get("venue_text"), 200) if mode is not OpportunityMode.online else None,
        city_text=city,
        eligible_major_ids=major_ids,
        min_semester=ms or 1,
        topic_tags=sorted(set(topics)),
        required_skill_tags=sorted(set(skills)),
        evidence=evidence,
        district_code=district,
        lat=lat,
        lng=lng,
        issues=issues,
    )
    return item, issues
