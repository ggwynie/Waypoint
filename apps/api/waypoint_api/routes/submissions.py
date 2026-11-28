"""Submit a listing (§ 9 POST /submissions, § 11 Submit, § 12.6 limits, § 12.11 always to the queue)."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Request
from waypoint_core.text import titles_match
from waypoint_core.timeutil import WIB, wib_date

from ..auth import CurrentUser
from ..db import Db
from ..errors import ApiError, field_error
from ..feed import iso, now_utc
from ..ratelimit import limiter
from ..schemas import SubmissionIn, SubmissionOut

router = APIRouter(prefix="/submissions", tags=["submissions"])
DAILY_LIMIT = 5


def out(r: dict[str, Any]) -> SubmissionOut:
    p = r["payload"]
    return SubmissionOut(
        id=str(r["id"]),
        title=p["title"],
        category=p["category"],
        registration_deadline=p["registration_deadline"],
        status=r["status"],
        review_reason=r["review_reason"],
        created_at=iso(r["created_at"]),
    )


@router.post("", status_code=201)
def submit(body: SubmissionIn, request: Request, user: CurrentUser, db: Db) -> SubmissionOut:
    now = now_utc()
    today = wib_date(now)
    if body.registration_deadline <= today:
        raise field_error("registration_deadline", "The deadline must be in the future.")
    if body.registration_deadline > today + timedelta(days=365):
        raise field_error("registration_deadline", "The deadline must be within a year.")
    if body.mode == "online" and body.district_code:
        raise field_error("district_code", "Online listings have no district.")
    if body.district_code and not db.execute("select 1 from app.districts where code = %s", (body.district_code,)).fetchone():
        raise field_error("district_code", "Pick the district from the list.")

    start_of_day = now.astimezone(WIB).replace(hour=0, minute=0, second=0, microsecond=0)
    sent_today = db.execute(
        "select count(*) as n from app.submissions where submitted_by = %s and created_at >= %s", (user.id, start_of_day)
    ).fetchone()
    if sent_today and sent_today["n"] >= DAILY_LIMIT:
        retry = int((start_of_day + timedelta(days=1) - now).total_seconds())
        raise ApiError(429, "rate_limited", "You've sent 5 today. Try again tomorrow.", headers={"Retry-After": str(max(1, retry))})
    limiter.hit("submit_ip", request.client.host if request.client else "unknown")

    listed = db.execute(
        """select id::text as id, title from app.opportunities
           where category = %s::app.category and status in ('published', 'needs_review') and registration_deadline > now()""",
        (body.category,),
    ).fetchall()
    waiting = db.execute(
        "select id::text as id, payload->>'title' as title from app.submissions where status = 'pending' and payload->>'category' = %s",
        (body.category,),
    ).fetchall()
    dupes = [{"opportunity_id": r["id"], "title": r["title"]} for r in listed if titles_match(r["title"], body.title)]
    dupes += [{"opportunity_id": None, "title": r["title"]} for r in waiting if titles_match(r["title"], body.title)]
    if dupes:
        raise ApiError(409, "conflict", "This is already listed.", dupes[:3])

    payload = {
        "title": body.title,
        "category": body.category,
        "organizer": body.organizer,
        "mode": body.mode,
        "city_text": None,
        "venue_text": None,
        "starts_on": None,
        "ends_on": None,
        "registration_deadline": body.registration_deadline.isoformat(),
        "summary": body.summary,
        "requirements": body.requirements,
        "fee": body.fee,
        "eligible_majors_text": [],
        "min_semester": None,
        "topic_tags": [],
        "required_skill_tags": [],
        "detail_url": body.source_url,
        "evidence": {"title": body.title, "registration_deadline": body.registration_deadline.isoformat(), "organizer": body.organizer},
        "source_url": body.source_url,
        "district_code": body.district_code,
    }
    row = db.execute(
        "insert into app.submissions (submitted_by, payload) values (%s, %s) returning id, payload, status::text as status, review_reason, created_at",
        (user.id, psycopg_json(payload)),
    ).fetchone()
    assert row is not None
    return out(row)


@router.get("/mine")
def mine(user: CurrentUser, db: Db) -> list[SubmissionOut]:
    rows = db.execute(
        "select id, payload, status::text as status, review_reason, created_at from app.submissions where submitted_by = %s order by created_at desc",
        (user.id,),
    ).fetchall()
    return [out(r) for r in rows]


def psycopg_json(value: dict[str, Any]) -> Any:
    from psycopg.types.json import Jsonb

    return Jsonb(value)
