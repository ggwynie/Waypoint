"""Daily run (§ 14): load ok/degraded sources → fetch → clean → extract → validate → merge → refresh → record.
Each source is isolated; a database outage fails fast with a non-zero exit."""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from .clean import detail_links, page_text, sha256
from .extract import MAX_CALLS_PER_RUN, PROMPT_VERSION, BudgetSpent, Deferred, Extractor, Result
from .fetch import Blocked, Fetcher, FetchError, NotAllowed, Page
from .merge import merge
from .validate import District, Issue, check_item, load_synonyms

log = logging.getLogger("waypoint.pipeline")
Conn = psycopg.Connection[dict[str, Any]]
MIN_TEXT = 200
FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


@dataclass
class Stats:
    pages: int = 0
    new: int = 0
    valid: int = 0
    published: int = 0
    needs_review: int = 0
    rejected: int = 0
    errors: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {**self.__dict__, "errors": self.errors[:10]}


class FixtureFetcher:
    """Reads pipeline/fixtures/<source_id>/list.html and the detail pages it links to by file name. No network."""

    def __init__(self, source: dict[str, Any]) -> None:
        self.dir = FIXTURES / str(source["id"])
        self.list_urls = set(source["list_urls"])

    def page(self, url: str) -> Page:
        name = "list.html" if url in self.list_urls else url.rstrip("/").rsplit("/", 1)[-1] + ".html"
        path = self.dir / name
        if not path.exists():
            raise FetchError(f"no fixture {name}")
        return Page(url=url, status=200, html=path.read_text(encoding="utf-8"))


class FixtureExtractor:
    """Cached extractions in pipeline/fixtures/extractions/<sha256 of page text>.json. No model calls."""

    calls = 0

    def extract(self, text: str) -> Result:
        path = FIXTURES / "extractions" / f"{sha256(text)}.json"
        if not path.exists():
            return Result({"items": []}, "fixture")
        return Result(json.loads(path.read_text(encoding="utf-8")), "fixture")


class SourceBudget:
    """Shares the run's 40 model calls fairly: each source gets an even part of what is left, so one large
    source cannot starve the others. Pages it cannot afford are not stored and are extracted next run."""

    def __init__(self, inner: Extractor | FixtureExtractor, limit: int) -> None:
        self.inner, self.limit, self.used = inner, limit, 0

    @property
    def calls(self) -> int:
        return self.inner.calls

    def extract(self, text: str) -> Result:
        if self.used >= self.limit:
            raise BudgetSpent
        self.used += 1
        return self.inner.extract(text)


def reference(db: Conn) -> tuple[dict[str, int], dict[str, District]]:
    majors = {r["slug"]: r["id"] for r in db.execute("select id, slug from app.majors").fetchall()}
    districts = {
        r["code"]: (r["name"], r["city_name"], float(r["lat"]), float(r["lng"]))
        for r in db.execute("select code, name, city_name, lat, lng from app.districts").fetchall()
    }
    return load_synonyms(majors), districts


def process_page(
    db: Conn,
    source: dict[str, Any],
    page: Page,
    extractor: Extractor | FixtureExtractor | SourceBudget,
    now: datetime,
    stats: Stats,
    synonyms: dict[str, int],
    districts: dict[str, District],
    dry_run: bool,
) -> int:
    """Returns how many items the page yielded."""
    text = page_text(page.html)
    if len(text) < MIN_TEXT:
        return 0
    digest = sha256(text)
    stats.pages += 1
    known = db.execute(
        """select rp.id::text as id, exists(select 1 from app.extractions e where e.raw_page_id = rp.id) as extracted
           from app.raw_pages rp where rp.source_id = %s and rp.url = %s and rp.content_sha256 = %s""",
        (source["id"], page.url, digest),
    ).fetchone()
    if known and known["extracted"]:
        # Unchanged page: no new extraction, but its listings are still shown, so they are checked again (§ 14).
        if not dry_run:
            db.execute(
                """update app.opportunities o set last_verified_at = %s from app.opportunity_sources os
                   where os.opportunity_id = o.id and os.source_id = %s and os.url = %s and o.status in ('published', 'needs_review')""",
                (now, source["id"], page.url),
            )
            db.execute("update app.opportunity_sources set seen_at = %s where source_id = %s and url = %s", (now, source["id"], page.url))
        return -1
    result = extractor.extract(text)
    payload = result.payload
    items = payload.get("items") if isinstance(payload.get("items"), list) else None
    issues: list[Issue] = []
    if items is None:
        issues.append(Issue("L1", "items", "invalid_json", "model output is not a valid items list"))
        items = []
    accepted = []
    for i, raw in enumerate(items):
        if not isinstance(raw, dict):
            issues.append(Issue("L1", f"items[{i}]", "invalid", "item is not an object"))
            continue
        item, item_issues = check_item(raw, text, now, frozenset(source["allowed_hosts"]), synonyms, districts)
        for iss in item_issues:
            iss.detail = f"item {i}: {iss.detail}"
        issues.extend(item_issues)
        if item is None:
            stats.rejected += 1
        else:
            accepted.append(item)
    if items == [] and not issues:
        # Out-of-scope pages (staff notices, scholarships, past events) come back empty: record why, not "valid".
        issues.append(Issue("L1", "items", "no_items", "no opportunity on this page meets the criteria"))
    status = "rejected" if items == [] or not accepted else ("needs_review" if issues else "valid")
    if dry_run:
        stats.valid += len(accepted)
        log.info("dry run: %s → %d items, %d accepted", page.url[:80], len(items), len(accepted))
        return len(items)
    if known:
        raw_id = known["id"]
    else:
        stats.new += 1
        row = db.execute(
            """insert into app.raw_pages (source_id, url, http_status, content_sha256, clean_text) values (%s, %s, %s, %s, %s)
               on conflict (source_id, url, content_sha256) do update set fetched_at = now() returning id::text as id""",
            (source["id"], page.url, page.status, digest, text),
        ).fetchone()
        assert row is not None
        raw_id = row["id"]
    ext = db.execute(
        """insert into app.extractions (raw_page_id, model, prompt_version, payload, status, errors)
           values (%s, %s, %s, %s, %s::app.extraction_status, %s) returning id::text as id""",
        (raw_id, result.model, PROMPT_VERSION, Jsonb(payload), status, Jsonb([x.as_dict() for x in issues])),
    ).fetchone()
    assert ext is not None
    for item in accepted:
        oid, after = merge(db, item, source, page.url, ext["id"], now)
        db.execute("update app.extractions set opportunity_id = %s where id = %s and opportunity_id is null", (oid, ext["id"]))
        stats.valid += 1
        if after == "published":
            stats.published += 1
        elif after == "needs_review":
            stats.needs_review += 1
    return len(items)


def run_daily(
    db: Conn,
    *,
    fixtures: bool = False,
    dry_run: bool = False,
    only: int | None = None,
    extractor: Extractor | FixtureExtractor | None = None,
    fetcher_for: Callable[[dict[str, Any]], Any] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    extractor = extractor or (FixtureExtractor() if fixtures else Extractor())
    sources = db.execute(
        """select id, name, kind::text as kind, status::text as status, allowed_hosts, list_urls, consecutive_failures
           from app.sources where status in ('ok', 'degraded') and (%s::int is null or id = %s) order by id""",
        (only, only),
    ).fetchall()
    prev = db.execute(
        "select summary from app.pipeline_runs where job = 'pipeline_daily' and status <> 'failed' order by started_at desc limit 1"
    ).fetchone()
    prev_summary = (prev or {}).get("summary") or {}
    run_id = None
    if not dry_run:
        r = db.execute(
            "insert into app.pipeline_runs (job, started_at, status, summary) values ('pipeline_daily', %s, 'ok', '{}') returning id",
            (now,),
        ).fetchone()
        run_id = r["id"] if r else None
        db.commit()
    synonyms, districts = reference(db)
    summary: dict[str, Any] = {}
    failed = 0
    for index, source in enumerate(sources):
        stats = Stats()
        budget = SourceBudget(extractor, max(1, (MAX_CALLS_PER_RUN - extractor.calls) // (len(sources) - index)))
        fetcher = (
            fetcher_for(source) if fetcher_for else (FixtureFetcher(source) if fixtures else Fetcher(frozenset(source["allowed_hosts"])))
        )
        found = 0
        try:
            for list_url in source["list_urls"]:
                listing = fetcher.page(list_url)
                pages = [listing]
                for url in detail_links(listing.html, listing.url, frozenset(source["allowed_hosts"])):
                    try:
                        pages.append(fetcher.page(url))
                    except (FetchError, NotAllowed) as e:
                        stats.errors.append(str(e)[:120])
                    except Blocked as e:
                        # A challenged detail page is skipped, never bypassed; only the listing page can block the source.
                        stats.errors.append(f"skipped {url[:80]}: {e}")
                for page in pages:
                    try:
                        n = process_page(db, source, page, budget, now, stats, synonyms, districts, dry_run)
                        found += max(n, 0) if n >= 0 else int(prev_summary.get(str(source["id"]), {}).get("valid", 0) > 0)
                    except Deferred as e:
                        stats.errors.append(f"deferred: {e}")
                    except BudgetSpent:
                        stats.errors.append("model call cap reached; rest waits for the next run")
                        break
            if not dry_run:
                had = int(prev_summary.get(str(source["id"]), {}).get("valid", 0))
                degraded = found == 0 and had > 0
                db.execute(
                    """update app.sources set consecutive_failures = 0, last_success_at = %s,
                         status = %s::app.source_status where id = %s""",
                    (now, "degraded" if degraded else "ok", source["id"]),
                )
                if degraded:
                    stats.errors.append("0 items where the last run had some; nothing deleted")
                db.commit()
        except Blocked as e:
            stats.errors.append(f"blocked: {e}")
            failed += 1
            if not dry_run:
                db.rollback()
                db.execute("update app.sources set status = 'blocked' where id = %s", (source["id"],))
                db.commit()
        except (FetchError, NotAllowed) as e:
            stats.errors.append(str(e)[:160])
            failed += 1
            if not dry_run:
                db.rollback()
                db.execute(
                    """update app.sources set consecutive_failures = consecutive_failures + 1,
                         status = case when consecutive_failures + 1 >= 3 then 'degraded'::app.source_status else status end where id = %s""",
                    (source["id"],),
                )
                db.commit()
        except psycopg.OperationalError:
            raise
        except Exception as e:
            stats.errors.append(f"{type(e).__name__}: {str(e)[:120]}")
            failed += 1
            if not dry_run:
                db.rollback()
        summary[str(source["id"])] = stats.as_dict()
        log.info("source %s: %s", source["id"], {k: v for k, v in stats.as_dict().items() if k != "errors"})
    if not dry_run:
        withdraw_missing(db, now)
        status = "ok" if failed == 0 else ("failed" if failed == len(sources) and sources else "partial")
        db.execute(
            "update app.pipeline_runs set finished_at = now(), status = %s, summary = %s where id = %s", (status, Jsonb(summary), run_id)
        )
        db.commit()
    return summary


def withdraw_missing(db: Conn, now: datetime) -> None:
    """A published listing whose sources stopped showing it for two daily runs is withdrawn (§ 7.3)."""
    rows = db.execute(
        """update app.opportunities o set status = 'withdrawn'
           where o.status = 'published' and o.registration_deadline > %s
             and exists (select 1 from app.opportunity_sources os where os.opportunity_id = o.id and os.extraction_id is not null)
             and not exists (select 1 from app.opportunity_sources os where os.opportunity_id = o.id and os.seen_at > %s)
           returning o.id""",
        (now, now - timedelta(days=2, hours=12)),
    ).fetchall()
    if rows:
        db.execute(
            "update app.reminders set status = 'cancelled' where status = 'scheduled' and opportunity_id = any(%s)",
            ([r["id"] for r in rows],),
        )
