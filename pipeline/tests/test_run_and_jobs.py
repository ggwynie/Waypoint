from datetime import UTC, datetime, timedelta

import psycopg
import pytest
from psycopg.rows import dict_row
from waypoint_pipeline import jobs
from waypoint_pipeline.extract import Result
from waypoint_pipeline.fetch import Blocked, FetchError, Page
from waypoint_pipeline.run import run_daily

NOW = datetime(2026, 11, 28, 3, 0, tzinfo=UTC)
DETAIL = """<html><body><article><h1>Lomba UI/UX Nasional 2026</h1>
<p>Penyelenggara: Himpunan Mahasiswa Informatika. Lomba desain antarmuka untuk mahasiswa S1 seluruh Indonesia.
Pendaftaran dibuka sampai Batas pendaftaran 20 Desember 2026. Kompetisi dilaksanakan secara online melalui Zoom.
Peserta adalah tim berisi dua sampai tiga mahasiswa aktif. Biaya pendaftaran gratis untuk semua peserta.</p></article></body></html>"""
LIST = '<html><body><main><a href="/lomba/ui-ux-nasional">Lomba UI/UX Nasional 2026 untuk mahasiswa</a></main></body></html>'
ITEM = {
    "title": "Lomba UI/UX Nasional 2026",
    "category": "competition",
    "organizer": "Himpunan Mahasiswa Informatika",
    "mode": "online",
    "registration_deadline": "2026-12-20",
    "summary": "A national UI/UX design competition for undergraduate teams.",
    "requirements": "Teams of two to three active students.",
    "fee": "Free",
    "topic_tags": ["ui_ux"],
    "required_skill_tags": [],
    "evidence": {
        "title": "Lomba UI/UX Nasional 2026",
        "registration_deadline": "Batas pendaftaran 20 Desember 2026",
        "organizer": "Himpunan Mahasiswa Informatika",
    },
}


class SiteFetcher:
    def __init__(self, source, fail=None):
        self.source, self.fail = source, fail

    def page(self, url):
        if self.fail:
            raise self.fail
        host = self.source["allowed_hosts"][0]
        return Page(url=url, status=200, html=LIST if url in self.source["list_urls"] else DETAIL.replace("Zoom", f"Zoom ({host})"))


class FakeExtractor:
    calls = 0

    def extract(self, text):
        self.calls += 1
        return Result({"items": [ITEM] if "Lomba UI/UX" in text else []}, "test-model")


@pytest.fixture
def db(database_url):
    with psycopg.connect(database_url, autocommit=True) as c:
        c.execute(
            """truncate app.audit_log, app.reminders, app.saved_items, app.profile_tags, app.profiles, app.opportunity_tags,
               app.opportunity_sources, app.extractions, app.raw_pages, app.opportunities, app.pipeline_runs, auth.users cascade"""
        )
        c.execute("update app.sources set status = 'disabled', consecutive_failures = 0 where id between 10 and 15")
    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        yield conn


def enable(db, *ids):
    db.execute("update app.sources set status = 'ok' where id = any(%s)", (list(ids),))
    db.commit()


def test_single_source_goes_to_review_then_agreement_publishes(db):
    enable(db, 13)
    ex = FakeExtractor()
    summary = run_daily(db, extractor=ex, fetcher_for=SiteFetcher, now=NOW)
    assert summary["13"]["needs_review"] == 1 and summary["13"]["published"] == 0
    opp = db.execute("select status::text as s, fee, requirements, trust_level::text as t from app.opportunities").fetchall()
    assert opp == [{"s": "needs_review", "fee": "Free", "requirements": "Teams of two to three active students.", "t": "official"}]
    ext = db.execute("select status::text as s, prompt_version, model from app.extractions").fetchone()
    assert ext == {"s": "valid", "prompt_version": "extract_v2", "model": "test-model"}

    # Unchanged page next day: no new model call, last_verified_at refreshed.
    calls = ex.calls
    run_daily(db, extractor=ex, fetcher_for=SiteFetcher, now=NOW + timedelta(days=1))
    assert ex.calls == calls
    assert db.execute("select last_verified_at from app.opportunities").fetchone()["last_verified_at"] == NOW + timedelta(days=1)

    # A second, independent source shows the same listing: agreement 2 publishes it.
    enable(db, 12)
    summary = run_daily(db, extractor=ex, fetcher_for=SiteFetcher, now=NOW + timedelta(days=2), only=12)
    assert summary["12"]["published"] == 1
    row = db.execute(
        "select status::text as s, trust_level::text as t, (select count(*) from app.opportunity_sources) as n from app.opportunities"
    ).fetchone()
    assert row == {"s": "published", "t": "official", "n": 2}
    run = db.execute("select job, status, summary from app.pipeline_runs order by started_at desc limit 1").fetchone()
    assert run["job"] == "pipeline_daily" and run["status"] == "ok" and "12" in run["summary"]


def test_failing_source_is_isolated_and_counted(db):
    enable(db, 13, 14)

    def fetch_for(source):
        return SiteFetcher(source, fail=FetchError("timeout") if source["id"] == 14 else None)

    summary = run_daily(db, extractor=FakeExtractor(), fetcher_for=fetch_for, now=NOW)
    assert summary["13"]["needs_review"] == 1 and summary["14"]["errors"] == ["timeout"]
    assert db.execute("select consecutive_failures from app.sources where id = 14").fetchone()["consecutive_failures"] == 1
    assert db.execute("select status from app.pipeline_runs order by started_at desc limit 1").fetchone()["status"] == "partial"
    for day in (1, 2):
        run_daily(db, extractor=FakeExtractor(), fetcher_for=fetch_for, now=NOW + timedelta(days=day), only=14)
    assert db.execute("select status::text as s from app.sources where id = 14").fetchone()["s"] == "degraded"


def test_blocked_source_is_never_retried(db):
    enable(db, 15)
    run_daily(db, extractor=FakeExtractor(), fetcher_for=lambda s: SiteFetcher(s, fail=Blocked("CAPTCHA")), now=NOW)
    assert db.execute("select status::text as s from app.sources where id = 15").fetchone()["s"] == "blocked"
    assert run_daily(db, extractor=FakeExtractor(), fetcher_for=SiteFetcher, now=NOW) == {}


def test_invalid_model_output_is_rejected(db):
    enable(db, 13)

    class Broken:
        calls = 0

        def extract(self, text):
            return Result({"_invalid_json": True}, "test-model", repaired=True)

    run_daily(db, extractor=Broken(), fetcher_for=SiteFetcher, now=NOW)
    assert {r["status"] for r in db.execute("select status::text as status from app.extractions").fetchall()} == {"rejected"}
    assert db.execute("select count(*) as n from app.opportunities").fetchone()["n"] == 0


def test_dry_run_writes_nothing(db):
    enable(db, 13)
    run_daily(db, extractor=FakeExtractor(), fetcher_for=SiteFetcher, now=NOW, dry_run=True)
    for table in ("raw_pages", "extractions", "opportunities", "pipeline_runs"):
        assert db.execute(f"select count(*) as n from app.{table}").fetchone()["n"] == 0, table  # noqa: S608


def seed_saved(db, deadline_days=3, confirmed=True):
    uid = "11111111-1111-1111-1111-111111111111"
    db.execute(
        "insert into auth.users (id, email, email_confirmed_at) values (%s, 'rani@example.com', %s)", (uid, NOW if confirmed else None)
    )
    db.execute(
        """insert into app.profiles (id, display_name, semester, major_id, distance_origin, home_district_code, consent_version)
           values (%s, 'Rani', 5, 1, 'home', '3171010', 'v1')""",
        (uid,),
    )
    opps = []
    for title in ("Data Science Competition", "Cloud Security Seminar"):
        o = db.execute(
            """insert into app.opportunities (title, category, organizer, mode, registration_deadline, summary, trust_level, status,
                 primary_source_url, last_verified_at, dedupe_key)
               values (%s, 'competition', 'Org', 'online', %s, '', 'official', 'published', 'https://example.org', now(), %s) returning id""",
            (title, NOW + timedelta(days=deadline_days), title),
        ).fetchone()
        opps.append(o["id"])
        db.execute("insert into app.saved_items (profile_id, opportunity_id) values (%s, %s)", (uid, o["id"]))
        for ch in ("email", "in_app"):
            db.execute(
                "insert into app.reminders (profile_id, opportunity_id, offset_days, due_on, channel) values (%s, %s, 3, %s, %s)",
                (uid, o["id"], (NOW + timedelta(hours=7)).date(), ch),
            )
    db.commit()
    return uid, opps


def test_reminders_send_one_combined_email_and_are_idempotent(db):
    seed_saved(db)
    sent = []

    def send(to, subject, text, html):
        sent.append((to, subject, text))
        return 200, "msg-1"

    summary = jobs.reminders(db, send=send, now=NOW)
    assert summary["sent"] == 1 and summary["in_app"] == 2
    assert len(sent) == 1 and sent[0][1] == "2 saved deadlines are coming up"
    assert "Data Science Competition" in sent[0][2] and "/r/" in sent[0][2] and "?t=" in sent[0][2]
    assert jobs.reminders(db, send=send, now=NOW)["sent"] == 0
    assert len(sent) == 1


def test_reminders_never_email_an_unconfirmed_address(db):
    seed_saved(db, confirmed=False)
    sent = []
    jobs.reminders(db, send=lambda *a: (sent.append(a), (200, "x"))[1], now=NOW)
    assert sent == []


def test_reminder_failures_retry_then_stop(db):
    seed_saved(db)
    for _ in range(4):
        jobs.reminders(db, send=lambda *a: (503, ""), now=NOW)
    rows = db.execute("select status::text as s, attempts from app.reminders where channel = 'email'").fetchall()
    assert rows == [{"s": "failed", "attempts": 3}] * 2


def test_quota_hit_keeps_rows_scheduled_and_fails_the_job(db):
    seed_saved(db)

    def send(*a):
        raise jobs.QuotaHit

    with pytest.raises(jobs.QuotaHit):
        jobs.reminders(db, send=send, now=NOW)
    assert {r["s"] for r in db.execute("select status::text as s from app.reminders where channel = 'email'").fetchall()} == {"scheduled"}


def test_expire_closes_past_deadlines_and_cancels_reminders(db):
    seed_saved(db, deadline_days=3)
    summary = jobs.expire(db, now=NOW + timedelta(days=4))
    assert summary["expired"] == 2
    assert {r["s"] for r in db.execute("select status::text as s from app.reminders").fetchall()} == {"cancelled"}


def test_auth_delete_retry(db):
    db.execute("insert into app.audit_log (action, entity, entity_id) values ('auth_delete_pending', 'auth_user', 'abc')")
    db.commit()
    assert jobs.retry_auth_deletes(db, lambda uid: False) == {"pending": 1, "deleted": 0}
    assert jobs.retry_auth_deletes(db, lambda uid: True) == {"pending": 1, "deleted": 1}
    assert jobs.retry_auth_deletes(db, lambda uid: True) == {"pending": 0, "deleted": 0}


def test_challenged_detail_page_is_skipped_not_blocking(db):
    enable(db, 13)

    class Mixed(SiteFetcher):
        def page(self, url):
            if url not in self.source["list_urls"]:
                raise Blocked("CAPTCHA or bot challenge on the page")
            return super().page(url)

    summary = run_daily(db, extractor=FakeExtractor(), fetcher_for=Mixed, now=NOW)
    assert any(e.startswith("skipped") for e in summary["13"]["errors"])
    assert db.execute("select status::text as s from app.sources where id = 13").fetchone()["s"] == "ok"


def test_model_budget_is_shared_across_sources(db):
    enable(db, 10, 11, 12, 13, 14, 15)

    class Counting(FakeExtractor):
        def __init__(self):
            self.calls = 34  # only 6 calls left this run

        def extract(self, text):
            return super().extract(text)

    ex = Counting()
    summary = run_daily(db, extractor=ex, fetcher_for=SiteFetcher, now=NOW)
    assert all(summary[str(i)]["pages"] >= 1 for i in range(10, 16))


class EmptyExtractor(FakeExtractor):
    def extract(self, text):
        self.calls += 1
        return Result({"items": []}, "test-model")


def test_page_without_qualifying_items_is_rejected_with_a_reason(db):
    enable(db, 13)
    run_daily(db, extractor=EmptyExtractor(), fetcher_for=SiteFetcher, now=NOW)
    rows = db.execute("select status::text as s, errors from app.extractions").fetchall()
    assert rows and all(r["s"] == "rejected" and r["errors"][0]["code"] == "no_items" for r in rows)
    assert db.execute("select count(*) as n from app.opportunities").fetchone()["n"] == 0
