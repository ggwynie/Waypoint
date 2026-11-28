"""Day-based rules run in Asia/Jakarta (WIB, UTC+7, no daylight saving), AGENTS.md § 3.10."""

from datetime import UTC, date, datetime, time, timedelta, timezone

WIB = timezone(timedelta(hours=7), "WIB")


def wib_date(moment: datetime) -> date:
    """Calendar date in WIB of an aware datetime."""
    if moment.tzinfo is None:
        raise ValueError("naive datetime: store and pass UTC-aware times")
    return moment.astimezone(WIB).date()


def end_of_day_wib(day: date) -> datetime:
    """23:59:59 WIB on `day`, returned in UTC. Used when a source gives a date only."""
    return datetime.combine(day, time(23, 59, 59), WIB).astimezone(UTC)


def days_left(deadline: datetime, now: datetime) -> int:
    """Whole days from today to the deadline day, both in WIB."""
    return (wib_date(deadline) - wib_date(now)).days
