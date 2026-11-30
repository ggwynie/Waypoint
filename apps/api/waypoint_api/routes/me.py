"""Profile routes (§ 6.3, § 9 Me, § 11 Setup and Delete account, § 12.2 consent gate)."""

from __future__ import annotations

import logging
import time
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Query, Response

from ..auth import AuthedUser, CurrentUser
from ..config import settings
from ..db import Db
from ..errors import ApiError, field_error
from ..feed import learned, profile_row
from ..schemas import DeleteMe, LatLng, Me, MePatch, MePut, Pilot

router = APIRouter(prefix="/me", tags=["me"])
log = logging.getLogger("waypoint.api")

FIELDS = (
    "display_name",
    "semester",
    "major_id",
    "campus_id",
    "home_district_code",
    "distance_origin",
    "radius_km",
    "fallback_mode",
    "looking_for",
    "email_reminders",
    "in_app_reminders",
    "theme",
    "consent_version",
)


def email_of(db: Db, uid: str, fallback: str) -> str:
    row = db.execute("select email from auth.users where id = %s", (uid,)).fetchone()
    return (row["email"] if row and row["email"] else fallback) or ""


def me_out(db: Db, uid: str, email: str) -> Me:
    p = profile_row(db, uid)
    if p is None:
        raise ApiError(404, "profile_missing", "Finish setup first.")
    _, learned_list = learned(db, uid)
    tags = [
        r["slug"]
        for r in db.execute(
            "select t.slug from app.profile_tags pt join app.tags t on t.id = pt.tag_id where pt.profile_id = %s order by t.id", (uid,)
        ).fetchall()
    ]
    home = LatLng(lat=p["home_lat"], lng=p["home_lng"]) if p["home_lat"] is not None else None
    campus = LatLng(lat=p["campus_lat"], lng=p["campus_lng"]) if p["campus_lat"] is not None else None
    origin = (home or campus) if p["distance_origin"] == "home" else (campus or home)
    is_admin = db.execute("select 1 from app.admins where profile_id = %s", (uid,)).fetchone() is not None
    pilot_row = db.execute(
        "select pilot_consent_version, joined_at, keep_account from app.pilot_participants where profile_id = %s", (uid,)
    ).fetchone()
    pilot = (
        Pilot(
            pilot_consent_version=pilot_row["pilot_consent_version"],
            joined_at=pilot_row["joined_at"].isoformat(),
            keep_account=pilot_row["keep_account"],
        )
        if pilot_row
        else None
    )
    return Me(
        display_name=p["display_name"],
        email=email_of(db, uid, email),
        semester=p["semester"],
        major_id=p["major_id"],
        campus_id=p["campus_id"],
        home_district_code=p["home_district_code"],
        distance_origin=p["distance_origin"],
        radius_km=p["radius_km"],
        fallback_mode=p["fallback_mode"],
        looking_for=list(p["looking_for"]),
        email_reminders=p["email_reminders"],
        in_app_reminders=p["in_app_reminders"],
        theme=p["theme"],
        consent_version=p["consent_version"],
        tags=tags,
        learned=learned_list,
        origin=origin,
        campus=campus,
        is_admin=is_admin,
        pilot=pilot,
    )


def check_refs(db: Db, v: dict[str, Any]) -> list[int]:
    """Field-level 422s for unknown references and the origin rules; returns tag ids."""
    if not db.execute("select 1 from app.majors where id = %s", (v["major_id"],)).fetchone():
        raise field_error("major_id", "Pick your major from the list.")
    if v.get("campus_id") is not None and not db.execute("select 1 from app.campuses where id = %s", (v["campus_id"],)).fetchone():
        raise field_error("campus_id", "Pick your campus from the list.")
    if (
        v.get("home_district_code") is not None
        and not db.execute("select 1 from app.districts where code = %s", (v["home_district_code"],)).fetchone()
    ):
        raise field_error("home_district_code", "Pick your district from the list.")
    if v["distance_origin"] == "home" and not v.get("home_district_code"):
        raise field_error("home_district_code", "Pick your home district, or measure from campus.")
    if v["distance_origin"] == "campus" and not v.get("campus_id"):
        raise field_error("campus_id", "Pick your campus, or measure from home.")
    slugs = list(dict.fromkeys(v.get("tags") or []))
    rows = db.execute("select id, slug from app.tags where slug = any(%s)", (slugs,)).fetchall()
    if len(rows) != len(slugs):
        known = {r["slug"] for r in rows}
        raise field_error("tags", f"Unknown interests or skills: {', '.join(s for s in slugs if s not in known)}.")
    return [r["id"] for r in rows]


UPSERT_PROFILE = """
insert into app.profiles (id, display_name, semester, major_id, campus_id, home_district_code, distance_origin, radius_km,
  fallback_mode, looking_for, email_reminders, in_app_reminders, theme, consent_version, consented_at)
values (%(id)s, %(display_name)s, %(semester)s, %(major_id)s, %(campus_id)s, %(home_district_code)s, %(distance_origin)s::app.distance_origin,
  %(radius_km)s, %(fallback_mode)s::app.fallback_mode, %(looking_for)s::app.category[], %(email_reminders)s, %(in_app_reminders)s,
  %(theme)s::app.theme, %(consent_version)s, case when %(consent_changed)s then now() else null end)
on conflict (id) do update set
  display_name = excluded.display_name, semester = excluded.semester, major_id = excluded.major_id, campus_id = excluded.campus_id,
  home_district_code = excluded.home_district_code, distance_origin = excluded.distance_origin, radius_km = excluded.radius_km,
  fallback_mode = excluded.fallback_mode, looking_for = excluded.looking_for, email_reminders = excluded.email_reminders,
  in_app_reminders = excluded.in_app_reminders, theme = excluded.theme, consent_version = excluded.consent_version,
  consented_at = case when %(consent_changed)s then now() else app.profiles.consented_at end
"""


def write_profile(db: Db, uid: str, v: dict[str, Any], tag_ids: list[int] | None, consent_changed: bool) -> None:
    db.execute(UPSERT_PROFILE, {**{c: v.get(c) for c in FIELDS}, "id": uid, "consent_changed": consent_changed})
    if tag_ids is not None:
        db.execute("delete from app.profile_tags where profile_id = %s", (uid,))
        for t in tag_ids:
            db.execute("insert into app.profile_tags (profile_id, tag_id) values (%s, %s)", (uid, t))


@router.get("", response_model=None)
def get_me(user: AuthedUser, db: Db, export: Annotated[int, Query(ge=0, le=1)] = 0) -> Me | dict[str, Any]:
    out = me_out(db, user.id, user.email)
    if not export:
        return out
    q = lambda sql: db.execute(sql, (user.id,)).fetchall()  # noqa: E731
    return {
        "profile": out.model_dump(),
        "saved_items": q("select * from app.saved_items where profile_id = %s"),
        "reminders": q("select * from app.reminders where profile_id = %s"),
        "feedback_events": q("select * from app.feedback_events where profile_id = %s"),
        "hidden_items": q("select * from app.hidden_items where profile_id = %s"),
        "impressions": q("select * from app.impressions where profile_id = %s"),
        "relevance_ratings": q("select * from app.relevance_ratings where profile_id = %s"),
        "submissions": q("select id, payload, status, review_reason, created_at from app.submissions where submitted_by = %s"),
    }


@router.put("")
def put_me(body: MePut, user: AuthedUser, db: Db) -> Me:
    existing = profile_row(db, user.id)
    v = body.model_dump()
    v["display_name"] = v.get("display_name") or (user.email.split("@")[0][:60] if user.email else "Student")
    defaults = {
        "distance_origin": "home",
        "radius_km": 25,
        "fallback_mode": "online_first",
        "looking_for": ["internship", "seminar", "call_for_papers", "competition"],
        "email_reminders": True,
        "in_app_reminders": True,
        "theme": "light",
    }
    for k, d in defaults.items():
        if v.get(k) is None:
            v[k] = d
    tag_ids = check_refs(db, v)
    consent_changed = existing is None or existing["consent_version"] != v["consent_version"]
    write_profile(db, user.id, v, tag_ids, consent_changed)
    return me_out(db, user.id, user.email)


@router.patch("")
def patch_me(body: MePatch, user: CurrentUser, db: Db) -> Me:
    p = profile_row(db, user.id)
    if p is None:
        raise ApiError(404, "profile_missing", "Finish setup first.")
    changes = body.model_dump(exclude_unset=True)
    for k in changes:
        if changes[k] is None and k not in ("campus_id", "home_district_code"):
            raise field_error(k, "This field can't be empty.")
    v = {c: p[c] for c in FIELDS} | {k: val for k, val in changes.items() if k != "tags"}
    v["looking_for"] = list(v["looking_for"])
    v["tags"] = changes.get("tags")
    if "tags" not in changes:
        v["tags"] = [
            r["slug"]
            for r in db.execute(
                "select t.slug from app.profile_tags pt join app.tags t on t.id = pt.tag_id where pt.profile_id = %s", (user.id,)
            ).fetchall()
        ]
    tag_ids = check_refs(db, v)
    write_profile(
        db,
        user.id,
        v,
        tag_ids if "tags" in changes else None,
        "consent_version" in changes and changes["consent_version"] != p["consent_version"],
    )
    if changes.get("email_reminders") is False:
        db.execute(
            "update app.reminders set status = 'cancelled' where profile_id = %s and channel = 'email' and status = 'scheduled'", (user.id,)
        )
    return me_out(db, user.id, user.email)


def delete_auth_user(uid: str) -> bool:
    s = settings()
    if not s.service_role_key or not s.supabase_url:
        return False
    for attempt in range(3):
        try:
            r = httpx.delete(
                f"{s.supabase_url.rstrip('/')}/auth/v1/admin/users/{uid}",
                headers={"apikey": s.service_role_key, "Authorization": f"Bearer {s.service_role_key}"},
                timeout=10,
            )
            if r.status_code in (200, 204, 404):
                return True
        except httpx.HTTPError:
            pass
        time.sleep(0.5 * (attempt + 1))
    return False


@router.delete("", status_code=204)
def delete_me(body: DeleteMe, user: AuthedUser, db: Db) -> Response:
    email = email_of(db, user.id, user.email)
    if not email or body.confirm_email.casefold() != email.casefold():
        raise field_error("confirm_email", "Type the email you sign in with to confirm.")
    demo = settings().demo_account_email
    if demo and email.casefold() == demo.casefold():
        raise ApiError(403, "forbidden", "The shared demo account can't be deleted.")
    # Cascades remove profile_tags, saved_items, reminders, feedback_events, hidden_items, impressions,
    # relevance_ratings and admins; submissions.submitted_by becomes null (§ 7.6).
    db.execute("delete from app.profiles where id = %s", (user.id,))
    db.execute(
        "insert into app.audit_log (actor_id, action, entity, entity_id) values (null, 'account_deleted', 'profile', %s)", (user.id,)
    )
    done = delete_auth_user(user.id)
    db.execute(
        "insert into app.audit_log (actor_id, action, entity, entity_id) values (null, %s, 'auth_user', %s)",
        ("auth_delete_done" if done else "auth_delete_pending", user.id),
    )
    if not done:
        log.warning("auth delete pending for one account; the daily job retries it")
    return Response(status_code=204)
