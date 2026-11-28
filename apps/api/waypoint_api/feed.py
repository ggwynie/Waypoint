"""Loads the student and listings, ranks them with waypoint_core, and shapes FeedItems. No Fit math here (§ 3.2)."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlparse

import psycopg
from waypoint_core.enums import Category, DistanceOrigin, FallbackMode, OpportunityMode, TrustLevel
from waypoint_core.ranking import Listing, Point, Ranked, Student, learned_weight, rank_feed, rank_one

from .errors import ApiError
from .schemas import FeedItem, FitPartOut, Learned

Conn = psycopg.Connection[dict[str, Any]]

LISTING_SQL = """
select o.id::text as id, o.title, o.category::text as category, o.organizer, o.mode::text as mode, o.venue_text, o.requirements, o.fee,
       o.registration_deadline, o.lat::float8 as lat, o.lng::float8 as lng, o.eligible_major_ids, o.min_semester,
       o.trust_level::text as trust_level, o.primary_source_url, o.last_verified_at, o.status::text as status,
       coalesce(array(select t.slug from app.opportunity_tags ot join app.tags t on t.id = ot.tag_id
                      where ot.opportunity_id = o.id and ot.role = 'topic' order by t.id), '{}') as topic_tags,
       coalesce(array(select t.slug from app.opportunity_tags ot join app.tags t on t.id = ot.tag_id
                      where ot.opportunity_id = o.id and ot.role = 'required_skill' order by t.id), '{}') as required_skill_tags,
       coalesce(array(select m.name from app.majors m where m.id = any(o.eligible_major_ids) order by m.id), '{}') as eligible_major_names,
       exists(select 1 from app.saved_items s where s.profile_id = %(uid)s and s.opportunity_id = o.id) as is_saved
from app.opportunities o
where (%(ids)s::uuid[] is null or o.id = any(%(ids)s::uuid[]))
  and (not %(feed)s or (
        o.status = 'published' and o.registration_deadline > now()
        and not exists (select 1 from app.hidden_items h where h.profile_id = %(uid)s and h.opportunity_id = o.id)
        and (%(q)s::text is null or o.title ilike %(qp)s or o.organizer ilike %(qp)s or o.summary ilike %(qp)s)))
"""


def listing_params(uid: str, *, ids: list[str] | None = None, feed: bool = False, q: str | None = None) -> dict[str, Any]:
    """One static query for every listing read: a feed (published, open, not hidden, text) or specific ids."""
    return {"uid": uid, "ids": ids, "feed": feed, "q": q, "qp": f"%{escape_like(q)}%" if q else None}


def now_utc() -> datetime:
    return datetime.now(UTC)


def iso(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def tag_labels(db: Conn) -> dict[str, str]:
    return {r["slug"]: r["label"] for r in db.execute("select slug, label from app.tags").fetchall()}


def learned(db: Conn, uid: str) -> tuple[dict[str, float], list[Learned]]:
    rows = db.execute(
        """select t.slug, e.created_at from app.feedback_events e join app.tags t on t.id = e.tag_id
           where e.profile_id = %s and e.kind = 'not_relevant' order by e.created_at""",
        (uid,),
    ).fetchall()
    now = now_utc()
    ages: dict[str, list[float]] = defaultdict(list)
    last: dict[str, datetime] = {}
    for r in rows:
        ages[r["slug"]].append((now - r["created_at"]).total_seconds() / 86400)
        last[r["slug"]] = r["created_at"]
    weights = {t: learned_weight(a) for t, a in ages.items()}
    out = [Learned(tag=t, weight=round(w, 2), last_clicked_at=iso(last[t])) for t, w in sorted(weights.items())]
    return weights, out


def profile_row(db: Conn, uid: str) -> dict[str, Any] | None:
    return db.execute(
        """select p.*, p.looking_for::text[] as looking_for, m.name as major_name,
                  d.lat::float8 as home_lat, d.lng::float8 as home_lng,
                  c.lat::float8 as campus_lat, c.lng::float8 as campus_lng
           from app.profiles p
           join app.majors m on m.id = p.major_id
           left join app.districts d on d.code = p.home_district_code
           left join app.campuses c on c.id = p.campus_id
           where p.id = %s""",
        (uid,),
    ).fetchone()


def student_from(db: Conn, p: dict[str, Any], weights: dict[str, float]) -> Student:
    tags = db.execute(
        "select t.slug, t.kind::text as kind from app.profile_tags pt join app.tags t on t.id = pt.tag_id where pt.profile_id = %s",
        (p["id"],),
    ).fetchall()
    return Student(
        major_id=p["major_id"],
        major_name=p["major_name"],
        semester=p["semester"],
        origin_kind=DistanceOrigin(p["distance_origin"]),
        home=Point(p["home_lat"], p["home_lng"]) if p["home_lat"] is not None else None,
        campus=Point(p["campus_lat"], p["campus_lng"]) if p["campus_lat"] is not None else None,
        radius_km=p["radius_km"],
        fallback_mode=FallbackMode(p["fallback_mode"]),
        looking_for=frozenset(Category(c) for c in p["looking_for"]),
        interests=frozenset(t["slug"] for t in tags if t["kind"] == "interest"),
        skills=frozenset(t["slug"] for t in tags if t["kind"] == "skill"),
        weights=weights,
    )


def load_student(db: Conn, uid: str) -> Student:
    p = profile_row(db, uid)
    if p is None:
        raise ApiError(404, "profile_missing", "Finish setup first.")
    weights, _ = learned(db, uid)
    return student_from(db, p, weights)


def to_listing(r: dict[str, Any]) -> Listing:
    return Listing(
        id=r["id"],
        category=Category(r["category"]),
        mode=OpportunityMode(r["mode"]),
        location=Point(r["lat"], r["lng"]) if r["lat"] is not None else None,
        eligible_major_ids=tuple(r["eligible_major_ids"]) if r["eligible_major_ids"] is not None else None,
        eligible_major_names=tuple(r["eligible_major_names"]),
        min_semester=r["min_semester"],
        topic_tags=tuple(r["topic_tags"]),
        required_skill_tags=tuple(r["required_skill_tags"]),
        registration_deadline=r["registration_deadline"],
        trust_level=TrustLevel(r["trust_level"]),
    )


def feed_item(r: dict[str, Any], k: Ranked) -> FeedItem:
    return FeedItem(
        id=r["id"],
        title=r["title"],
        category=Category(r["category"]),
        organizer=r["organizer"],
        mode=OpportunityMode(r["mode"]),
        venue_text=r["venue_text"],
        requirements=r["requirements"],
        fee=r["fee"],
        registration_deadline=iso(r["registration_deadline"]),
        days_left=k.days_left,
        distance_km=k.distance_km,
        in_radius=k.in_radius,
        eligible=k.eligible,
        block_reason=k.block_reason,
        fit=k.fit,
        fit_parts=[FitPartOut(key=p.key, points=p.points, max=p.max, explain=p.explain) for p in k.fit_parts],  # type: ignore[arg-type]
        why=k.why,
        trust_level=TrustLevel(r["trust_level"]),
        primary_source_url=r["primary_source_url"],
        source_host=urlparse(r["primary_source_url"]).hostname or "",
        last_verified_at=iso(r["last_verified_at"]),
        topic_tags=list(r["topic_tags"]),
        required_skill_tags=list(r["required_skill_tags"]),
        min_semester=r["min_semester"] if r["min_semester"] and r["min_semester"] > 1 else None,
        is_saved=r["is_saved"],
        lat=r["lat"],
        lng=r["lng"],
    )


def escape_like(q: str) -> str:
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def ranked_feed(db: Conn, uid: str, category: Category | None, q: str | None, limit: int) -> list[FeedItem]:
    """Filters (published, open, not hidden, category, text) then the § 8 order."""
    s = load_student(db, uid)
    if category is not None:
        s = Student(**{**s.__dict__, "looking_for": frozenset({category})})
    text = q.strip() if q and q.strip() else None
    rows = db.execute(LISTING_SQL, listing_params(uid, feed=True, q=text)).fetchall()
    by_id = {r["id"]: r for r in rows}
    ranked = rank_feed(s, (to_listing(r) for r in rows), now_utc(), tag_labels(db))
    return [feed_item(by_id[k.listing.id], k) for k in ranked[:limit]]


def items_by_ids(db: Conn, uid: str, ids: list[str], s: Student | None = None) -> dict[str, FeedItem]:
    """FeedItems for specific listings (saved items, one opportunity), whatever their status."""
    if not ids:
        return {}
    s = s or load_student(db, uid)
    rows = db.execute(LISTING_SQL, listing_params(uid, ids=ids)).fetchall()
    labels, now = tag_labels(db), now_utc()
    return {r["id"]: feed_item(r, rank_one(s, to_listing(r), now, labels)) for r in rows}


def is_uuid(value: str) -> bool:
    """Checked in Python: a bad cast inside the request transaction would abort it."""
    try:
        uuid.UUID(value)
    except ValueError:
        return False
    return True


def listing_row(db: Conn, uid: str, opportunity_id: str) -> dict[str, Any] | None:
    if not is_uuid(opportunity_id):
        return None
    return db.execute(LISTING_SQL, listing_params(uid, ids=[opportunity_id])).fetchone()
