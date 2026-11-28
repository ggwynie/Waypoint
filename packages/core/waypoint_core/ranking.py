"""Fit score and feed order: the only implementation of AGENTS.md § 8.

fit = round(30·major + 30·match + 20·distance + 10·prep_time + 10·trust), 0–100.
Hybrid listings score the full distance part (reachable online) and sort with online ones,
but keep their on-site distance for display (§ 6.1, § 8).
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime

from .enums import TRUST_VALUE, Category, DistanceOrigin, FallbackMode, OpportunityMode, TrustLevel
from .timeutil import days_left

WEIGHTS = {"major": 30, "match": 30, "distance": 20, "prep_time": 10, "trust": 10}
LEARN_STEP = 0.2
LEARN_FLOOR = 0.5
LEARN_HALF_LIFE_DAYS = 14.0


@dataclass(frozen=True)
class Point:
    lat: float
    lng: float


@dataclass(frozen=True)
class Student:
    major_id: int
    major_name: str
    semester: int
    origin_kind: DistanceOrigin
    home: Point | None
    campus: Point | None
    radius_km: int
    fallback_mode: FallbackMode
    looking_for: frozenset[Category]
    interests: frozenset[str]
    skills: frozenset[str]
    weights: Mapping[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class Listing:
    id: str
    category: Category
    mode: OpportunityMode
    location: Point | None
    eligible_major_ids: tuple[int, ...] | None
    eligible_major_names: tuple[str, ...]
    min_semester: int
    topic_tags: tuple[str, ...]
    required_skill_tags: tuple[str, ...]
    registration_deadline: datetime
    trust_level: TrustLevel


@dataclass(frozen=True)
class FitPart:
    key: str
    points: float
    max: int
    explain: str


@dataclass(frozen=True)
class Ranked:
    listing: Listing
    fit: int
    fit_parts: tuple[FitPart, ...]
    why: str
    eligible: bool
    block_reason: str | None
    distance_km: int | None
    in_radius: bool
    days_left: int
    group: str


def round_half_up(x: float) -> int:
    """Python's round() is banker's rounding; the spec means ordinary rounding."""
    return math.floor(x + 0.5)


def haversine_km(a: Point, b: Point) -> float:
    r = 6371.0088
    p1, p2 = math.radians(a.lat), math.radians(b.lat)
    dp, dl = p2 - p1, math.radians(b.lng - a.lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def origin_of(s: Student) -> Point | None:
    """Chosen origin, else the other one, else None (§ 8 Origin)."""
    first, other = (s.home, s.campus) if s.origin_kind is DistanceOrigin.home else (s.campus, s.home)
    return first if first is not None else other


def origin_word(s: Student) -> str:
    """Word for the origin actually used, so the reason matches the number."""
    if s.origin_kind is DistanceOrigin.home:
        return "home" if s.home is not None else "campus"
    return "campus" if s.campus is not None else "home"


def learned_weight(event_ages_days: Iterable[float]) -> float:
    """w(t) = max(0.5, Π (1 − 0.2 · 0.5^(age/14))) over active not_relevant events on one tag."""
    w = 1.0
    for age in event_ages_days:
        w *= 1 - LEARN_STEP * 0.5 ** (max(0.0, age) / LEARN_HALF_LIFE_DAYS)
    return max(LEARN_FLOOR, w)


def major_part(s: Student, x: Listing) -> float:
    if x.eligible_major_ids is None:
        return 0.6
    return 1.0 if s.major_id in x.eligible_major_ids else 0.0


def match_part(s: Student, x: Listing) -> tuple[float, list[str]]:
    topics = [t for t in x.topic_tags if t in s.interests]
    skills = [t for t in x.required_skill_tags if t in s.skills]
    denom = len(x.topic_tags) + len(x.required_skill_tags)
    if denom == 0:
        return 0.5, []
    num = sum(s.weights.get(t, 1.0) for t in topics) + len(skills)
    return num / denom, topics + skills


def distance_part(d: float | None, radius: int, reachable_online: bool) -> float:
    if reachable_online:
        return 1.0
    if d is None:
        return 0.5
    return 1 - 0.5 * d / radius if d <= radius else 0.25 * radius / d


def prep_part(n: int) -> float:
    if 7 <= n <= 30:
        return 1.0
    if n > 30:
        return 0.7
    if 3 <= n <= 6:
        return 0.6
    return 0.2


def _join(words: Sequence[str]) -> str:
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def block_reason(s: Student, x: Listing) -> str | None:
    if s.semester < x.min_semester:
        return f"For semester {x.min_semester} and up. You are in semester {s.semester}."
    if x.eligible_major_ids is not None and s.major_id not in x.eligible_major_ids:
        names = list(x.eligible_major_names) or ["listed majors"]
        return f"Open to {_join(names)} only."
    return None


def rank_one(s: Student, x: Listing, now: datetime, labels: Mapping[str, str]) -> Ranked:
    online_ok = x.mode in (OpportunityMode.online, OpportunityMode.hybrid)
    origin = origin_of(s)
    d_exact = (
        haversine_km(origin, x.location) if origin is not None and x.location is not None and x.mode is not OpportunityMode.online else None
    )
    d_km = round_half_up(d_exact) if d_exact is not None else None
    n = days_left(x.registration_deadline, now)

    m = major_part(s, x)
    mt, matched = match_part(s, x)
    dist = distance_part(d_exact, s.radius_km, online_ok)
    prep = prep_part(n)
    trust = TRUST_VALUE[x.trust_level]
    raw = {"major": m, "match": mt, "distance": dist, "prep_time": prep, "trust": trust}
    fit = round_half_up(sum(WEIGHTS[k] * v for k, v in raw.items()))

    word = origin_word(s)
    in_radius = online_ok or d_exact is None or d_exact <= s.radius_km
    reason = block_reason(s, x)
    eligible = reason is None

    explain = {
        "major": "Open to all majors: 0.6 of 30."
        if x.eligible_major_ids is None
        else (f"{s.major_name} is listed by the organizer: full 30." if m == 1.0 else f"{s.major_name} is not listed: 0 of 30."),
        "match": "No topics or required skills stated: half of 30."
        if not (x.topic_tags or x.required_skill_tags)
        else f"{len(matched)} of {len(x.topic_tags) + len(x.required_skill_tags)} topics and skills match you.",
        "distance": "Online: full 20."
        if online_ok
        else (
            "No location to measure from: half of 20."
            if d_km is None
            else f"{d_km} km from {word}, {'inside' if in_radius else 'outside'} your {s.radius_km} km radius."
        ),
        "prep_time": f"{n} {'day' if n == 1 else 'days'} to prepare.",
        "trust": {
            TrustLevel.official: "Official source: full 10.",
            TrustLevel.corroborated: "Confirmed by 2 sources: 8 of 10.",
            TrustLevel.reviewed: "Reviewed by admin: 6 of 10.",
        }[x.trust_level],
    }
    parts = tuple(FitPart(k, round(WEIGHTS[k] * v, 1), WEIGHTS[k], explain[k]) for k, v in raw.items())

    bits = ["your major is listed" if m == 1.0 else "open to all majors" if x.eligible_major_ids is None else f"not open to {s.major_name}"]
    if matched:
        bits.append("matches " + _join([labels.get(t, t) for t in matched]))
    if online_ok:
        bits.append("online")
    elif d_km is not None:
        bits.append(f"{d_km} km from {word}" + ("" if in_radius else ", outside your radius"))
    if 0 <= n <= 2:
        bits.append(f"closes in {n} {'day' if n == 1 else 'days'}")
    why = ", ".join(bits)
    why = why[0].upper() + why[1:]

    group = "C" if not eligible else ("A" if in_radius else "B")
    return Ranked(x, fit, parts, why, eligible, reason, d_km, in_radius, n, group)


def rank_feed(s: Student, listings: Iterable[Listing], now: datetime, labels: Mapping[str, str] | None = None) -> list[Ranked]:
    """Group A (eligible, reachable) by Fit, then B (eligible, beyond R) by fallback mode, then C (ineligible) by Fit.

    Callers filter status, deadline, hidden items and text search first; this applies the category
    and radius_only rules and the order.
    """
    lab = labels or {}
    ranked = [rank_one(s, x, now, lab) for x in listings if x.category in s.looking_for]
    if s.fallback_mode is FallbackMode.radius_only:
        ranked = [r for r in ranked if r.in_radius]

    def by_fit(r: Ranked) -> tuple[int, datetime, str]:
        return (-r.fit, r.listing.registration_deadline, r.listing.id)

    def by_distance(r: Ranked) -> tuple[int, datetime, str]:
        return (r.distance_km if r.distance_km is not None else 10**6, r.listing.registration_deadline, r.listing.id)

    a = sorted((r for r in ranked if r.group == "A"), key=by_fit)
    b = sorted((r for r in ranked if r.group == "B"), key=by_distance if s.fallback_mode is FallbackMode.nearest_first else by_fit)
    c = sorted((r for r in ranked if r.group == "C"), key=by_fit)
    return a + b + c
