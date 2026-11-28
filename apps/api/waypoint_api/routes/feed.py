"""Feed, map and single opportunity (§ 8, § 10, § 11 GET /feed)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query
from waypoint_core.enums import Category
from waypoint_core.ranking import rank_one

from ..auth import CurrentUser
from ..db import Db
from ..errors import ApiError, not_found
from ..feed import feed_item, listing_row, load_student, now_utc, ranked_feed, tag_labels, to_listing
from ..ratelimit import limiter
from ..schemas import FeedItem

router = APIRouter(tags=["feed"])


@router.get("/feed")
def feed(
    user: CurrentUser,
    db: Db,
    category: Category | None = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> list[FeedItem]:
    limiter.hit("feed", user.id)
    return ranked_feed(db, user.id, category, q, limit)


@router.get("/map")
def map_items(user: CurrentUser, db: Db) -> list[FeedItem]:
    """Same ranking as the feed, limited to listings with a map position."""
    limiter.hit("feed", user.id)
    return [x for x in ranked_feed(db, user.id, None, None, 100) if x.lat is not None and x.mode != "online"]


@router.get("/opportunities/{opportunity_id}")
def opportunity(opportunity_id: str, user: CurrentUser, db: Db) -> FeedItem:
    r = listing_row(db, user.id, opportunity_id)
    if r is None or r["status"] in ("needs_review", "rejected"):
        raise not_found("This listing doesn't exist.")
    if r["status"] in ("expired", "withdrawn") or r["registration_deadline"] <= now_utc():
        raise ApiError(410, "gone", "This listing has closed.")
    return feed_item(r, rank_one(load_student(db, user.id), to_listing(r), now_utc(), tag_labels(db)))
