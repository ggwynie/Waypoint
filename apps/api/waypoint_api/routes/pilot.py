"""Pilot consent (Data.md § 7 app.pilot_participants; proposal § 6.5). Ratings and impressions live in feedback.py."""

from __future__ import annotations

from fastapi import APIRouter

from ..auth import CurrentUser
from ..db import Db
from ..errors import not_found
from ..ratelimit import limiter
from ..schemas import Me, PilotJoin, PilotPatch
from .me import me_out

router = APIRouter(prefix="/pilot", tags=["pilot"])


@router.post("/join")
def join(body: PilotJoin, user: CurrentUser, db: Db) -> Me:
    """Idempotent: joining again keeps the first joined_at and records the latest consent version."""
    limiter.hit("write", user.id)
    db.execute(
        """insert into app.pilot_participants (profile_id, pilot_consent_version) values (%s, %s)
           on conflict (profile_id) do update set pilot_consent_version = excluded.pilot_consent_version""",
        (user.id, body.pilot_consent_version),
    )
    return me_out(db, user.id, user.email)


@router.patch("/me")
def patch_pilot(body: PilotPatch, user: CurrentUser, db: Db) -> Me:
    """End-of-pilot answer: keep the account, or have it deleted within 30 days after the pilot."""
    limiter.hit("write", user.id)
    row = db.execute(
        "update app.pilot_participants set keep_account = %s where profile_id = %s returning profile_id", (body.keep_account, user.id)
    ).fetchone()
    if row is None:
        raise not_found("You haven't joined the pilot.")
    return me_out(db, user.id, user.email)
