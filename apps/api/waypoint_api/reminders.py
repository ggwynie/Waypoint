"""Reminder rows for a saved item (§ 7.5). The unique key (profile, opportunity, offset, channel) makes this idempotent."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

import psycopg
from waypoint_core.timeutil import wib_date

OFFSETS = (7, 3, 1)


def due_dates(deadline: datetime, today: date) -> list[tuple[int, date]]:
    """Offsets whose due day is today or later (WIB)."""
    day = wib_date(deadline)
    return [(o, day - timedelta(days=o)) for o in OFFSETS if day - timedelta(days=o) >= today]


def schedule(
    db: psycopg.Connection[dict[str, Any]], uid: str, opportunity_id: str, deadline: datetime, today: date, email: bool, in_app: bool
) -> list[date]:
    """Creates future reminders, revives cancelled ones; never touches sent or failed rows. Returns the email due days."""
    channels = [c for c, on in (("email", email), ("in_app", in_app)) if on]
    out: list[date] = []
    for offset, due in due_dates(deadline, today):
        for ch in channels:
            db.execute(
                """insert into app.reminders (profile_id, opportunity_id, offset_days, due_on, channel)
                   values (%s, %s, %s, %s, %s::app.reminder_channel)
                   on conflict (profile_id, opportunity_id, offset_days, channel)
                   do update set status = 'scheduled', due_on = excluded.due_on, attempts = 0, last_error = null
                   where app.reminders.status = 'cancelled'""",
                (uid, opportunity_id, offset, due, ch),
            )
        out.append(due)
    return out


def cancel(db: psycopg.Connection[dict[str, Any]], uid: str, opportunity_id: str | None = None, channel: str | None = None) -> None:
    """Pending rows become cancelled on unsave, mute, email off, expiry or withdrawal."""
    db.execute(
        """update app.reminders set status = 'cancelled'
           where profile_id = %s and status = 'scheduled'
             and (%s::uuid is null or opportunity_id = %s::uuid)
             and (%s::app.reminder_channel is null or channel = %s::app.reminder_channel)""",
        (uid, opportunity_id, opportunity_id, channel, channel),
    )
