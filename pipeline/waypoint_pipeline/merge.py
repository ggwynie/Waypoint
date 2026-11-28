"""L3 agreement and merge into app.opportunities (§ 7.3). A single page never publishes alone: one source means admin review."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

import psycopg
from waypoint_core.text import dedupe_key, titles_match
from waypoint_core.timeutil import wib_date

from .validate import Item

Conn = psycopg.Connection[dict[str, Any]]


def _insert(db: Conn, item: Item, key: str, source: dict[str, Any], page_url: str, now: datetime) -> str:
    row = db.execute(
        """insert into app.opportunities (title, category, organizer, mode, district_code, lat, lng, venue_text, starts_at, ends_at,
             registration_deadline, summary, requirements, fee, eligible_major_ids, min_semester, trust_level, status,
             primary_source_url, last_verified_at, dedupe_key)
           values (%s, %s::app.category, %s, %s::app.opportunity_mode, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
             %s::app.trust_level, 'needs_review', %s, %s, %s)
           returning id::text as id""",
        (
            item.title,
            item.category,
            item.organizer,
            item.mode,
            item.district_code,
            item.lat,
            item.lng,
            item.venue_text,
            item.starts_at,
            item.ends_at,
            item.deadline,
            item.summary,
            item.requirements,
            item.fee,
            item.eligible_major_ids,
            item.min_semester,
            "official" if source["kind"] == "official" else "reviewed",
            page_url,
            now,
            key,
        ),
    ).fetchone()
    assert row is not None
    for slug in item.topic_tags:
        db.execute(
            "insert into app.opportunity_tags select %s, id, 'topic' from app.tags where slug = %s on conflict do nothing",
            (row["id"], slug),
        )
    for slug in item.required_skill_tags:
        db.execute(
            "insert into app.opportunity_tags select %s, id, 'required_skill' from app.tags where slug = %s on conflict do nothing",
            (row["id"], slug),
        )
    return str(row["id"])


def _seen(db: Conn, opportunity_id: str, extraction_id: str | None, source_id: int, page_url: str, item: Item, now: datetime) -> None:
    db.execute(
        """insert into app.opportunity_sources (opportunity_id, extraction_id, source_id, url, title_seen, deadline_seen, seen_at)
           values (%s, %s, %s, %s, %s, %s, %s)
           on conflict (opportunity_id, source_id, url, deadline_seen) do update set seen_at = excluded.seen_at, extraction_id = excluded.extraction_id""",
        (opportunity_id, extraction_id, source_id, page_url, item.title, wib_date(item.deadline), now),
    )


def merge(db: Conn, item: Item, source: dict[str, Any], page_url: str, extraction_id: str | None, now: datetime) -> tuple[str, str]:
    """Returns (opportunity_id, status after merge)."""
    key = dedupe_key(item.organizer, item.deadline, item.category)
    rows = db.execute(
        """select id::text as id, title, status::text as status from app.opportunities
           where status <> 'rejected' and split_part(dedupe_key, '|dup:', 1) = %s order by created_at""",
        (key,),
    ).fetchall()
    match = next((r for r in rows if titles_match(r["title"], item.title)), None)
    if match is None:
        if rows:
            # Same organizer, deadline and category but a different title: keep both and send both to review.
            new_id = _insert(db, item, f"{key}|dup:{uuid.uuid4().hex[:8]}", source, page_url, now)
            db.execute(
                "update app.opportunities set status = 'needs_review' where id = any(%s::uuid[]) and status = 'published'",
                ([r["id"] for r in rows],),
            )
        else:
            new_id = _insert(db, item, key, source, page_url, now)
        _seen(db, new_id, extraction_id, source["id"], page_url, item, now)
        return new_id, "needs_review"

    oid = match["id"]
    _seen(db, oid, extraction_id, source["id"], page_url, item, now)
    db.execute("update app.opportunities set last_verified_at = %s where id = %s", (now, oid))
    agreeing = db.execute(
        """select os.source_id, os.url, os.title_seen, s.kind::text as kind from app.opportunity_sources os
           join app.sources s on s.id = os.source_id where os.opportunity_id = %s and os.deadline_seen = %s""",
        (oid, wib_date(item.deadline)),
    ).fetchall()
    agreeing = [a for a in agreeing if titles_match(a["title_seen"], match["title"])]
    sources = {a["source_id"] for a in agreeing}
    if match["status"] == "needs_review" and len(sources) >= 2 and not item.issues:
        official = next((a for a in agreeing if a["kind"] == "official"), None)
        db.execute(
            """update app.opportunities set status = 'published', trust_level = %s::app.trust_level,
                 primary_source_url = coalesce(%s, primary_source_url) where id = %s""",
            ("official" if official else "corroborated", official["url"] if official else None, oid),
        )
        return oid, "published"
    return oid, match["status"]
