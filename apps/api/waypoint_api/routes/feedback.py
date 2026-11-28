"""Not relevant with Undo, learned-weight reset, and the pilot measures (§ 7.5, § 8 Learned weight, § 10)."""

from __future__ import annotations

from fastapi import APIRouter, Response
from waypoint_core.timeutil import days_left

from ..auth import CurrentUser
from ..db import Db
from ..errors import not_found
from ..feed import is_uuid, now_utc
from ..ratelimit import limiter
from ..schemas import FeedbackIn, ImpressionIn, RatingIn

router = APIRouter(tags=["feedback"])


def known(db: Db, opportunity_id: str) -> dict[str, object]:
    if not is_uuid(opportunity_id):
        raise not_found("This listing doesn't exist.")
    row = db.execute(
        "select id, registration_deadline from app.opportunities where id = %s and status <> 'rejected'", (opportunity_id,)
    ).fetchone()
    if row is None:
        raise not_found("This listing doesn't exist.")
    return row


@router.post("/feedback", status_code=204)
def feedback(body: FeedbackIn, user: CurrentUser, db: Db) -> Response:
    limiter.hit("write", user.id)
    known(db, body.opportunity_id)
    if body.kind == "not_relevant":
        tag = db.execute(
            "select tag_id from app.opportunity_tags where opportunity_id = %s and role = 'topic' order by tag_id limit 1",
            (body.opportunity_id,),
        ).fetchone()
        db.execute(
            "insert into app.feedback_events (profile_id, opportunity_id, kind, tag_id) values (%s, %s, 'not_relevant', %s)",
            (user.id, body.opportunity_id, tag["tag_id"] if tag else None),
        )
        db.execute(
            "insert into app.hidden_items (profile_id, opportunity_id) values (%s, %s) on conflict do nothing",
            (user.id, body.opportunity_id),
        )
    else:
        # Undo removes the hidden row and cancels the most recent Not relevant click on that item.
        db.execute("delete from app.hidden_items where profile_id = %s and opportunity_id = %s", (user.id, body.opportunity_id))
        db.execute(
            """delete from app.feedback_events where id = (
                 select id from app.feedback_events where profile_id = %s and opportunity_id = %s and kind = 'not_relevant'
                 order by created_at desc limit 1)""",
            (user.id, body.opportunity_id),
        )
        db.execute(
            "insert into app.feedback_events (profile_id, opportunity_id, kind) values (%s, %s, 'undo_not_relevant')",
            (user.id, body.opportunity_id),
        )
    return Response(status_code=204)


@router.delete("/feedback/learned", status_code=204)
def reset_learned(user: CurrentUser, db: Db) -> Response:
    """ "Reset to full weight": deletes this user's Not relevant events; hidden items stay hidden."""
    db.execute("delete from app.feedback_events where profile_id = %s and kind = 'not_relevant'", (user.id,))
    return Response(status_code=204)


@router.post("/impressions", status_code=204)
def impression(body: ImpressionIn, user: CurrentUser, db: Db) -> Response:
    """Written once per card, when it was at least half visible for a second (the client decides when)."""
    limiter.hit("write", user.id)
    row = known(db, body.opportunity_id)
    n = days_left(row["registration_deadline"], now_utc())  # type: ignore[arg-type]
    db.execute(
        "insert into app.impressions (profile_id, opportunity_id, days_left_at_first_seen) values (%s, %s, %s) on conflict do nothing",
        (user.id, body.opportunity_id, max(-32768, min(32767, n))),
    )
    return Response(status_code=204)


@router.post("/ratings", status_code=204)
def rating(body: RatingIn, user: CurrentUser, db: Db) -> Response:
    limiter.hit("write", user.id)
    known(db, body.opportunity_id)
    db.execute(
        """insert into app.relevance_ratings (profile_id, opportunity_id, rank_position, relevant) values (%s, %s, %s, %s)
           on conflict (profile_id, opportunity_id) do update set rank_position = excluded.rank_position, relevant = excluded.relevant, rated_at = now()""",
        (user.id, body.opportunity_id, body.rank_position, body.relevant),
    )
    return Response(status_code=204)
