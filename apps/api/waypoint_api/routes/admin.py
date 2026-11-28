"""Admin review queue, sources, runs and pilot aggregates (§ 9, § 10, § 12.4 audited, § 12.12 aggregates only)."""

from __future__ import annotations

from datetime import date
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Response
from psycopg.types.json import Jsonb
from waypoint_core.text import dedupe_key
from waypoint_core.timeutil import days_left, end_of_day_wib

from ..auth import Admin
from ..db import Db
from ..errors import ApiError, not_found
from ..feed import is_uuid, iso, now_utc
from ..schemas import ApproveIn, DuplicateOf, QueueItem, RejectIn, SourcePatch, SourceRow

router = APIRouter(prefix="/admin", tags=["admin"])
MIN_GROUP = 5


def audit(db: Db, actor: str, action: str, entity: str, entity_id: str, details: dict[str, Any] | None = None) -> None:
    db.execute(
        "insert into app.audit_log (actor_id, action, entity, entity_id, details) values (%s, %s, %s, %s, %s)",
        (actor, action, entity, entity_id, Jsonb(details or {})),
    )


def excerpt_around(text: str, quotes: list[str], width: int = 600) -> str:
    """Plain-text window of the page around the first evidence quote."""
    if not text:
        return ""
    low = text.lower()
    hits = [low.find(q.lower()) for q in quotes if q]
    at = min((h for h in hits if h >= 0), default=0)
    start = max(0, at - width // 3)
    return ("…" if start else "") + text[start : start + width].strip() + ("…" if start + width < len(text) else "")


@router.get("/queue")
def queue(_: Admin, db: Db) -> list[QueueItem]:
    now = now_utc()
    out: list[QueueItem] = []
    opps = db.execute(
        """select o.id::text as id, o.title, o.category::text as category, o.organizer, o.mode::text as mode, o.venue_text,
                  o.registration_deadline, o.eligible_major_ids, o.min_semester, o.requirements, o.fee, o.dedupe_key, o.primary_source_url,
                  coalesce(array(select m.name from app.majors m where m.id = any(o.eligible_major_ids) order by m.id), '{}') as majors,
                  s.name as source_name, s.kind::text as source_kind, e.payload, e.errors, rp.clean_text,
                  (select count(distinct os2.source_id) from app.opportunity_sources os2 where os2.opportunity_id = o.id) as sources
           from app.opportunities o
           left join lateral (select * from app.opportunity_sources os where os.opportunity_id = o.id order by os.seen_at limit 1) os on true
           left join app.sources s on s.id = os.source_id
           left join app.extractions e on e.id = os.extraction_id
           left join app.raw_pages rp on rp.id = e.raw_page_id
           where o.status = 'needs_review' and o.registration_deadline > now()
           order by o.registration_deadline"""
    ).fetchall()
    for r in opps:
        item = None
        if r["payload"]:
            items = r["payload"].get("items") or []
            item = next((x for x in items if x.get("title") == r["title"]), items[0] if items else None)
        ev = item.get("evidence", {}) if item else {}
        quotes = [q for q in (ev.get("title"), ev.get("registration_deadline"), ev.get("organizer")) if q]
        codes = {e.get("code") for e in (r["errors"] or [])}
        reasons: list[str] = []
        if r["sources"] <= 1:
            reasons.append("single_source")
        if not r["requirements"]:
            reasons.append("requirements_missing")
        if "l2_failed" in codes:
            reasons.append("l2_failed")
        base_key = r["dedupe_key"].split("|dup:", 1)[0]
        dup = db.execute(
            """select id::text as id, title, registration_deadline from app.opportunities
               where id <> %s and status <> 'rejected' and split_part(dedupe_key, '|dup:', 1) = %s limit 1""",
            (r["id"], base_key),
        ).fetchone()
        if dup:
            reasons.append("possible_duplicate")
        out.append(
            QueueItem(
                id=r["id"],
                kind="opportunity",
                title=r["title"],
                category=r["category"],
                organizer=r["organizer"],
                mode=r["mode"],
                venue_text=r["venue_text"],
                registration_deadline=iso(r["registration_deadline"]),
                days_left=days_left(r["registration_deadline"], now),
                eligible_majors=list(r["majors"]) if r["eligible_major_ids"] is not None else None,
                min_semester=r["min_semester"] if r["min_semester"] > 1 else None,
                requirements=r["requirements"],
                fee=r["fee"],
                trust_level="official" if r["source_kind"] == "official" else "reviewed",
                source_name=r["source_name"] or "Unknown source",
                source_host=urlparse(r["primary_source_url"]).hostname or "",
                source_excerpt=excerpt_around(r["clean_text"] or "", quotes),
                evidence=quotes,
                reasons=reasons,  # type: ignore[arg-type]
                duplicate_of=DuplicateOf(id=dup["id"], title=dup["title"], registration_deadline=iso(dup["registration_deadline"]))
                if dup
                else None,
            )
        )
    subs = db.execute("select id::text as id, payload from app.submissions where status = 'pending' order by created_at").fetchall()
    for r in subs:
        p = r["payload"]
        deadline = end_of_day_wib(date.fromisoformat(p["registration_deadline"]))
        if deadline <= now:
            continue
        ev = p.get("evidence") or {}
        out.append(
            QueueItem(
                id=r["id"],
                kind="submission",
                title=p["title"],
                category=p["category"],
                organizer=p["organizer"],
                mode=p["mode"],
                venue_text=p.get("venue_text"),
                registration_deadline=iso(deadline),
                days_left=days_left(deadline, now),
                eligible_majors=None,
                min_semester=None,
                requirements=p.get("requirements"),
                fee=p.get("fee"),
                trust_level="reviewed",
                source_name="Student submission",
                source_host=urlparse(p["source_url"]).hostname or "",
                source_excerpt=p.get("summary") or "",
                evidence=[q for q in (ev.get("title"), ev.get("organizer"), ev.get("registration_deadline")) if q],
                reasons=["student_submission"] + ([] if p.get("requirements") else ["requirements_missing"]),  # type: ignore[arg-type]
                duplicate_of=None,
            )
        )
    return sorted(out, key=lambda q: q.days_left)


@router.post("/opportunities/{opportunity_id}/approve", status_code=204)
def approve_opportunity(opportunity_id: str, body: ApproveIn, admin: Admin, db: Db) -> Response:
    if not is_uuid(opportunity_id):
        raise not_found("This item was already decided.")
    row = db.execute(
        """update app.opportunities o set status = 'published', requirements = %s, fee = %s, last_verified_at = now(),
             trust_level = case when exists (
               select 1 from app.opportunity_sources os join app.sources s on s.id = os.source_id
               where os.opportunity_id = o.id and s.kind = 'official') then 'official'::app.trust_level else 'reviewed'::app.trust_level end
           where id = %s and status = 'needs_review' returning id""",
        (body.requirements, body.fee, opportunity_id),
    ).fetchone()
    if row is None:
        raise not_found("This item was already decided.")
    audit(db, admin.id, "opportunity_approved", "opportunity", opportunity_id)
    return Response(status_code=204)


@router.post("/opportunities/{opportunity_id}/reject", status_code=204)
def reject_opportunity(opportunity_id: str, body: RejectIn, admin: Admin, db: Db) -> Response:
    if (
        not is_uuid(opportunity_id)
        or db.execute(
            "update app.opportunities set status = 'rejected' where id = %s and status = 'needs_review' returning id", (opportunity_id,)
        ).fetchone()
        is None
    ):
        raise not_found("This item was already decided.")
    audit(db, admin.id, "opportunity_rejected", "opportunity", opportunity_id, {"reason": body.reason})
    return Response(status_code=204)


@router.post("/submissions/{submission_id}/approve", status_code=204)
def approve_submission(submission_id: str, body: ApproveIn, admin: Admin, db: Db) -> Response:
    if not is_uuid(submission_id):
        raise not_found("This item was already decided.")
    sub = db.execute("select payload from app.submissions where id = %s and status = 'pending' for update", (submission_id,)).fetchone()
    if sub is None:
        raise not_found("This item was already decided.")
    p = sub["payload"]
    deadline = end_of_day_wib(date.fromisoformat(p["registration_deadline"]))
    key = dedupe_key(p["organizer"], deadline, p["category"])
    clash = db.execute(
        "select id::text as id, title from app.opportunities where dedupe_key = %s and status <> 'rejected'", (key,)
    ).fetchone()
    if clash:
        raise ApiError(409, "conflict", "This is already listed.", [{"opportunity_id": clash["id"], "title": clash["title"]}])
    place = None
    if p["mode"] != "online" and p.get("district_code"):
        place = db.execute("select lat, lng from app.districts where code = %s", (p["district_code"],)).fetchone()
    opp = db.execute(
        """insert into app.opportunities (title, category, organizer, mode, district_code, lat, lng, venue_text, registration_deadline,
             summary, requirements, fee, trust_level, status, primary_source_url, last_verified_at, dedupe_key)
           values (%s, %s::app.category, %s, %s::app.opportunity_mode, %s, %s, %s, %s, %s, %s, %s, %s, 'reviewed', 'published', %s, now(), %s)
           returning id::text as id""",
        (
            p["title"],
            p["category"],
            p["organizer"],
            p["mode"],
            p.get("district_code") if p["mode"] != "online" else None,
            place["lat"] if place else None,
            place["lng"] if place else None,
            p.get("venue_text"),
            deadline,
            (p.get("summary") or "")[:400],
            body.requirements if body.requirements is not None else p.get("requirements"),
            body.fee if body.fee is not None else p.get("fee"),
            p["source_url"],
            key,
        ),
    ).fetchone()
    assert opp is not None
    db.execute(
        "update app.submissions set status = 'approved', reviewed_by = %s, reviewed_at = now(), opportunity_id = %s where id = %s",
        (admin.id, opp["id"], submission_id),
    )
    audit(db, admin.id, "submission_approved", "submission", submission_id, {"opportunity_id": opp["id"]})
    return Response(status_code=204)


@router.post("/submissions/{submission_id}/reject", status_code=204)
def reject_submission(submission_id: str, body: RejectIn, admin: Admin, db: Db) -> Response:
    if (
        not is_uuid(submission_id)
        or db.execute(
            """update app.submissions set status = 'rejected', reviewed_by = %s, reviewed_at = now(), review_reason = %s
           where id = %s and status = 'pending' returning id""",
            (admin.id, body.reason, submission_id),
        ).fetchone()
        is None
    ):
        raise not_found("This item was already decided.")
    audit(db, admin.id, "submission_rejected", "submission", submission_id, {"reason": body.reason})
    return Response(status_code=204)


@router.get("/sources")
def sources(_: Admin, db: Db) -> list[SourceRow]:
    last = db.execute("select summary from app.pipeline_runs where job = 'pipeline_daily' order by started_at desc limit 1").fetchone()
    per = (last or {}).get("summary") or {}
    rows = db.execute(
        "select id, name, kind::text as kind, status::text as status, last_success_at, consecutive_failures from app.sources order by id"
    ).fetchall()
    out = []
    for r in rows:
        run = per.get(str(r["id"])) if isinstance(per, dict) else None
        out.append(
            SourceRow(
                id=r["id"],
                name=r["name"],
                kind=r["kind"],
                status=r["status"],
                last_success_at=iso(r["last_success_at"]) if r["last_success_at"] else None,
                consecutive_failures=r["consecutive_failures"],
                last_run={k: int(run.get(k, 0)) for k in ("pages", "new", "published", "needs_review")} if run else None,  # type: ignore[arg-type]
            )
        )
    return out


@router.patch("/sources/{source_id}", status_code=204)
def patch_source(source_id: int, body: SourcePatch, admin: Admin, db: Db) -> Response:
    row = db.execute("select status::text as status from app.sources where id = %s", (source_id,)).fetchone()
    if row is None:
        raise not_found("Source not found.")
    if row["status"] == "blocked":
        raise ApiError(409, "conflict", "A blocked source can't be re-enabled. Replace it instead.")
    db.execute(
        "update app.sources set status = %s::app.source_status, consecutive_failures = case when %s = 'ok' then 0 else consecutive_failures end where id = %s",
        (body.status, body.status, source_id),
    )
    audit(db, admin.id, "source_updated", "source", str(source_id), {"status": body.status})
    return Response(status_code=204)


@router.get("/runs")
def runs(_: Admin, db: Db) -> list[dict[str, Any]]:
    rows = db.execute(
        "select id::text as id, job, started_at, finished_at, status, summary from app.pipeline_runs order by started_at desc limit 50"
    ).fetchall()
    return [{**r, "started_at": iso(r["started_at"]), "finished_at": iso(r["finished_at"]) if r["finished_at"] else None} for r in rows]


@router.get("/metrics")
def metrics(_: Admin, db: Db) -> dict[str, Any]:
    """Pilot aggregates only, and none for a group smaller than five students (§ 12.12)."""
    r = db.execute(
        """select
             (select count(distinct profile_id) from app.relevance_ratings) as raters,
             (select avg(case when relevant then 1.0 else 0.0 end) from app.relevance_ratings) as relevant_share,
             (select count(distinct profile_id) from app.impressions) as viewers,
             (select avg(case when days_left_at_first_seen >= 7 then 1.0 else 0.0 end) from app.impressions) as early_share,
             (select count(*) from app.reminders where channel = 'email' and status = 'sent') as emails_sent,
             (select count(*) from app.reminders where channel = 'email' and status = 'failed') as emails_failed,
             (select count(*) from app.reminders where channel = 'email' and opened_at is not null) as emails_opened,
             (select count(distinct profile_id) from app.reminders where channel = 'email' and status = 'sent') as email_recipients,
             (select count(*) from app.opportunities where status = 'published' and registration_deadline <= now()) as expired_still_published"""
    ).fetchone()
    assert r is not None
    rel = round(float(r["relevant_share"]), 3) if r["raters"] >= MIN_GROUP and r["relevant_share"] is not None else None
    early = round(float(r["early_share"]), 3) if r["viewers"] >= MIN_GROUP and r["early_share"] is not None else None
    mail_ok = r["email_recipients"] >= MIN_GROUP
    return {
        "relevance": {"students": r["raters"] if r["raters"] >= MIN_GROUP else None, "relevant_share": rel},
        "early_discovery": {"students": r["viewers"] if r["viewers"] >= MIN_GROUP else None, "share_seen_7_plus_days_before": early},
        "reminders": {
            "sent": r["emails_sent"] if mail_ok else None,
            "failed": r["emails_failed"] if mail_ok else None,
            "open_rate": round(r["emails_opened"] / r["emails_sent"], 3) if mail_ok and r["emails_sent"] else None,
        },
        "freshness": {"expired_listings_still_published": r["expired_still_published"]},
        "note": "Groups under 5 students are withheld.",
    }
