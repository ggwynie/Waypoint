"""Saved items and reminders (§ 7.5, § 9, § 11 Save). Paths carry opportunity ids, never profile ids (§ 12.3)."""

from __future__ import annotations

import hashlib
import hmac
from typing import Annotated, Any

from fastapi import APIRouter, Query, Response
from waypoint_core.timeutil import wib_date

from .. import reminders
from ..auth import CurrentUser
from ..config import settings
from ..db import Db
from ..errors import ApiError, not_found
from ..feed import is_uuid, iso, items_by_ids, load_student, now_utc
from ..ratelimit import limiter
from ..schemas import ReminderOut, SavedOut, SavedPatch

router = APIRouter(tags=["saved"])


def open_listing(db: Db, opportunity_id: str) -> dict[str, Any]:
    """Saving needs a published, still-open listing: 404 if unknown, 410 if closed."""
    if not is_uuid(opportunity_id):
        raise not_found("This listing doesn't exist.")
    row = db.execute(
        "select id, status::text as status, registration_deadline from app.opportunities where id = %s", (opportunity_id,)
    ).fetchone()
    if row is None or row["status"] in ("needs_review", "rejected"):
        raise not_found("This listing doesn't exist.")
    if row["status"] != "published" or row["registration_deadline"] <= now_utc():
        raise ApiError(410, "gone", "This listing has closed.")
    return row


@router.get("/saved")
def list_saved(user: CurrentUser, db: Db) -> list[SavedOut]:
    rows = db.execute(
        """select s.opportunity_id::text as id, s.saved_at, s.muted, s.found_timing::text as found_timing, s.outcome::text as outcome
           from app.saved_items s join app.opportunities o on o.id = s.opportunity_id
           where s.profile_id = %s order by o.registration_deadline, o.id""",
        (user.id,),
    ).fetchall()
    items = items_by_ids(db, user.id, [r["id"] for r in rows], load_student(db, user.id))
    return [
        SavedOut(
            opportunity=items[r["id"]], saved_at=iso(r["saved_at"]), muted=r["muted"], found_timing=r["found_timing"], outcome=r["outcome"]
        )
        for r in rows
        if r["id"] in items
    ]


@router.post("/saved/{opportunity_id}", status_code=201)
def save(opportunity_id: str, user: CurrentUser, db: Db) -> dict[str, Any]:
    limiter.hit("write", user.id)
    row = open_listing(db, opportunity_id)
    inserted = db.execute(
        "insert into app.saved_items (profile_id, opportunity_id) values (%s, %s) on conflict do nothing returning saved_at",
        (user.id, opportunity_id),
    ).fetchone()
    if inserted is None:
        raise ApiError(409, "conflict", "Already saved.")
    prefs = db.execute("select email_reminders, in_app_reminders from app.profiles where id = %s", (user.id,)).fetchone()
    assert prefs is not None
    due = reminders.schedule(
        db, user.id, opportunity_id, row["registration_deadline"], wib_date(now_utc()), prefs["email_reminders"], prefs["in_app_reminders"]
    )
    return {"saved_at": iso(inserted["saved_at"]), "first_reminder_on": min(due).isoformat() if due else None}


@router.delete("/saved/{opportunity_id}", status_code=204)
def unsave(opportunity_id: str, user: CurrentUser, db: Db) -> Response:
    limiter.hit("write", user.id)
    if (
        not is_uuid(opportunity_id)
        or db.execute(
            "delete from app.saved_items where profile_id = %s and opportunity_id = %s returning 1", (user.id, opportunity_id)
        ).fetchone()
        is None
    ):
        raise not_found("This item isn't saved.")
    reminders.cancel(db, user.id, opportunity_id)
    return Response(status_code=204)


@router.patch("/saved/{opportunity_id}", status_code=204)
def patch_saved(opportunity_id: str, body: SavedPatch, user: CurrentUser, db: Db) -> Response:
    limiter.hit("write", user.id)
    if not is_uuid(opportunity_id):
        raise not_found("This item isn't saved.")
    current = db.execute(
        """select s.muted, o.registration_deadline from app.saved_items s join app.opportunities o on o.id = s.opportunity_id
           where s.profile_id = %s and s.opportunity_id = %s""",
        (user.id, opportunity_id),
    ).fetchone()
    if current is None:
        raise not_found("This item isn't saved.")
    changes = body.model_dump(exclude_unset=True)
    if "muted" in changes and changes["muted"] is None:
        raise ApiError(422, "validation_failed", "muted must be true or false.", [{"field": "muted", "message": "Must be true or false."}])
    db.execute(
        """update app.saved_items set
             muted = coalesce(%(muted)s, muted),
             found_timing = case when %(set_ft)s then %(ft)s::app.found_timing else found_timing end,
             outcome = case when %(set_oc)s then %(oc)s::app.outcome else outcome end
           where profile_id = %(uid)s and opportunity_id = %(oid)s""",
        {
            "muted": changes.get("muted"),
            "set_ft": "found_timing" in changes,
            "ft": changes.get("found_timing"),
            "set_oc": "outcome" in changes,
            "oc": changes.get("outcome"),
            "uid": user.id,
            "oid": opportunity_id,
        },
    )
    if changes.get("muted") is True:
        reminders.cancel(db, user.id, opportunity_id)
    elif changes.get("muted") is False and current["muted"]:
        prefs = db.execute("select email_reminders, in_app_reminders from app.profiles where id = %s", (user.id,)).fetchone()
        assert prefs is not None
        reminders.schedule(
            db,
            user.id,
            opportunity_id,
            current["registration_deadline"],
            wib_date(now_utc()),
            prefs["email_reminders"],
            prefs["in_app_reminders"],
        )
    return Response(status_code=204)


@router.get("/reminders")
def list_reminders(user: CurrentUser, db: Db) -> list[ReminderOut]:
    rows = db.execute(
        """select id::text as id, opportunity_id::text as opportunity_id, offset_days, due_on, channel::text as channel, status::text as status
           from app.reminders where profile_id = %s and status <> 'cancelled' order by due_on, offset_days desc, channel""",
        (user.id,),
    ).fetchall()
    return [ReminderOut(**{**r, "due_on": r["due_on"].isoformat()}) for r in rows]


def link_token(reminder_id: str) -> str:
    return hmac.new(settings().reminder_hmac_key.encode(), reminder_id.encode(), hashlib.sha256).hexdigest()


@router.post("/reminders/{reminder_id}/opened", status_code=204)
def opened(reminder_id: str, db: Db, t: Annotated[str, Query(min_length=16, max_length=128)]) -> Response:
    """Public, authenticated by the HMAC in the email link; records the first open only (§ 14)."""
    if not settings().reminder_hmac_key or not is_uuid(reminder_id) or not hmac.compare_digest(t, link_token(reminder_id)):
        raise not_found()
    db.execute("update app.reminders set opened_at = coalesce(opened_at, now()) where id = %s", (reminder_id,))
    return Response(status_code=204)
