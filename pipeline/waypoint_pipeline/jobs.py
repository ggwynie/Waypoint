"""Expire (00:05 WIB) and reminders (07:00 WIB), § 14. Both are idempotent and record a pipeline_runs row."""

from __future__ import annotations

import hashlib
import hmac
import html
import logging
import os
from collections import defaultdict
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
import psycopg
from psycopg.types.json import Jsonb
from waypoint_core.timeutil import wib_date

log = logging.getLogger("waypoint.jobs")
Conn = psycopg.Connection[dict[str, Any]]
MAX_ATTEMPTS = 3


class QuotaHit(Exception):
    """Resend's daily quota is used up; unsent rows stay scheduled and the job exits non-zero."""


def _record(db: Conn, job: str, started: datetime, status: str, summary: dict[str, Any]) -> None:
    db.execute(
        "insert into app.pipeline_runs (job, started_at, finished_at, status, summary) values (%s, %s, now(), %s, %s)",
        (job, started, status, Jsonb(summary)),
    )


def expire(db: Conn, now: datetime | None = None) -> dict[str, int]:
    """Deadline passed → expired, pending reminders cancelled. The feed query filters by deadline anyway (§ 7.3)."""
    started = now or datetime.now(UTC)
    rows = db.execute(
        "update app.opportunities set status = 'expired' where status = 'published' and registration_deadline <= %s returning id",
        (started,),
    ).fetchall()
    ids = [r["id"] for r in rows]
    cancelled = 0
    if ids:
        cancelled = db.execute(
            "update app.reminders set status = 'cancelled' where status in ('scheduled', 'failed') and opportunity_id = any(%s) returning id",
            (ids,),
        ).rowcount
    summary = {"expired": len(ids), "reminders_cancelled": cancelled}
    _record(db, "expire", started, "ok", summary)
    db.commit()
    return summary


def retry_auth_deletes(db: Conn, delete_user: Callable[[str], bool]) -> dict[str, int]:
    """Accounts whose Auth user could not be deleted at request time (§ 11 Delete account)."""
    started = datetime.now(UTC)
    pending = db.execute(
        """select distinct a.entity_id from app.audit_log a where a.action = 'auth_delete_pending'
           and not exists (select 1 from app.audit_log d where d.action = 'auth_delete_done' and d.entity_id = a.entity_id)"""
    ).fetchall()
    done = 0
    for r in pending:
        if delete_user(r["entity_id"]):
            db.execute(
                "insert into app.audit_log (action, entity, entity_id) values ('auth_delete_done', 'auth_user', %s)", (r["entity_id"],)
            )
            done += 1
    summary = {"pending": len(pending), "deleted": done}
    _record(db, "auth_delete_retry", started, "ok" if done == len(pending) else "partial", summary)
    db.commit()
    return summary


def supabase_delete_user(uid: str) -> bool:
    url, key = os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        return False
    try:
        r = httpx.delete(
            f"{url.rstrip('/')}/auth/v1/admin/users/{uid}", headers={"apikey": key, "Authorization": f"Bearer {key}"}, timeout=15
        )
    except httpx.HTTPError:
        return False
    return r.status_code in (200, 204, 404)


def link(reminder_id: str) -> str:
    key = os.environ.get("REMINDER_LINK_HMAC_KEY", "")
    token = hmac.new(key.encode(), reminder_id.encode(), hashlib.sha256).hexdigest()
    return f"{os.environ.get('WEB_ORIGIN', '').split(',')[0].rstrip('/')}/r/{reminder_id}?t={token}"


def render_email(rows: list[dict[str, Any]]) -> tuple[str, str, str]:
    """One combined email for everything due today. Plain text plus simple HTML; no tracking pixels."""
    lines = [
        f"- {r['title']}: closes in {r['offset_days']} {'day' if r['offset_days'] == 1 else 'days'}. Open: {link(r['id'])}" for r in rows
    ]
    subject = rows[0]["title"] + " closes soon" if len(rows) == 1 else f"{len(rows)} saved deadlines are coming up"
    text = (
        "Deadlines from your saved list in Waypoint:\n\n"
        + "\n".join(lines)
        + "\n\nYou get at most one email a day. Turn emails off in Reminders."
    )
    items = "".join(
        f'<li><a href="{html.escape(link(r["id"]))}">{html.escape(r["title"])}</a>: closes in {r["offset_days"]} {"day" if r["offset_days"] == 1 else "days"}</li>'
        for r in rows
    )
    body = f"<p>Deadlines from your saved list in Waypoint:</p><ul>{items}</ul><p>You get at most one email a day. Turn emails off in Reminders.</p>"
    return subject, text, body


def resend_send(to: str, subject: str, text: str, body: str) -> tuple[int, str]:
    r = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {os.environ.get('RESEND_API_KEY', '')}"},
        json={"from": os.environ.get("MAIL_FROM", ""), "to": [to], "subject": subject, "text": text, "html": body},
        timeout=20,
    )
    message_id = ""
    if r.status_code < 300:
        message_id = str(r.json().get("id", ""))
    elif r.status_code == 429 and "quota" in r.text.lower():
        raise QuotaHit
    return r.status_code, message_id


def reminders(db: Conn, send: Callable[[str, str, str, str], tuple[int, str]] = resend_send, now: datetime | None = None) -> dict[str, int]:
    started = now or datetime.now(UTC)
    today = wib_date(started)
    # Rows that should no longer go out: listing closed or withdrawn, item muted or unsaved, channel switched off.
    db.execute(
        """update app.reminders r set status = 'cancelled'
           where r.status in ('scheduled', 'failed') and r.due_on <= %s and (
             not exists (select 1 from app.saved_items s where s.profile_id = r.profile_id and s.opportunity_id = r.opportunity_id and not s.muted)
             or exists (select 1 from app.opportunities o where o.id = r.opportunity_id and (o.status <> 'published' or o.registration_deadline <= %s))
             or exists (select 1 from app.profiles p where p.id = r.profile_id and (
               (r.channel = 'email' and not p.email_reminders) or (r.channel = 'in_app' and not p.in_app_reminders))))""",
        (today, started),
    )
    in_app = db.execute(
        "update app.reminders set status = 'sent', sent_at = %s where channel = 'in_app' and status = 'scheduled' and due_on <= %s returning id",
        (started, today),
    ).rowcount
    due = db.execute(
        """select r.id::text as id, r.profile_id::text as profile_id, r.offset_days, o.title, u.email
           from app.reminders r
           join app.opportunities o on o.id = r.opportunity_id
           join auth.users u on u.id = r.profile_id
           where r.channel = 'email' and r.due_on <= %s and r.attempts < %s
             and (r.status = 'scheduled' or r.status = 'failed')
             and u.email is not null and u.email_confirmed_at is not null
             and not exists (select 1 from app.reminders x where x.profile_id = r.profile_id and x.channel = 'email'
                             and x.status = 'sent' and (x.sent_at at time zone 'Asia/Jakarta')::date = %s)
           order by r.profile_id, o.registration_deadline""",
        (today, MAX_ATTEMPTS, today),
    ).fetchall()
    by_user: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in due:
        by_user[r["profile_id"]].append(r)
    sent = failed = 0
    status = "ok"
    try:
        for rows in by_user.values():
            subject, text, body = render_email(rows)
            ids = [r["id"] for r in rows]
            try:
                code, message_id = send(rows[0]["email"], subject, text, body)
            except httpx.HTTPError:
                code, message_id = 503, ""
            if code < 300:
                db.execute(
                    "update app.reminders set status = 'sent', sent_at = %s, provider_message_id = %s, last_error = null where id = any(%s::uuid[])",
                    (started, message_id, ids),
                )
                sent += 1
            else:
                # Invalid address (422) will not succeed on retry; 429 and 5xx get up to three runs.
                db.execute(
                    """update app.reminders set status = 'failed', last_error = %s,
                         attempts = case when %s = 422 then %s else least(attempts + 1, %s) end
                       where id = any(%s::uuid[])""",
                    (f"resend {code}", code, MAX_ATTEMPTS, MAX_ATTEMPTS, ids),
                )
                failed += 1
            db.commit()
    except QuotaHit:
        status = "partial"
        log.error("email quota reached; remaining reminders stay scheduled")
    summary = {"sent": sent, "failed": failed, "skipped": 0, "in_app": in_app}
    _record(db, "reminders", started, status, summary)
    db.commit()
    if status != "ok":
        raise QuotaHit
    return summary
