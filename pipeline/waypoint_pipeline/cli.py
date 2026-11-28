"""waypoint-pipeline run|expire|reminders. Exit code is non-zero when the database is down or the email quota is hit."""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from . import jobs
from .run import run_daily


def load_env() -> None:
    env_file = Path(__file__).resolve().parents[2] / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


def main(argv: list[str] | None = None) -> int:
    load_env()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    ap = argparse.ArgumentParser(prog="waypoint-pipeline")
    sub = ap.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="daily crawl, extract, validate and merge")
    run.add_argument("--fixtures", action="store_true", help="read pipeline/fixtures, no network or model")
    run.add_argument("--dry-run", action="store_true", help="fetch and extract but write nothing")
    run.add_argument("--source", type=int, help="only this source id")
    sub.add_parser("expire", help="expire past deadlines and retry pending account deletions")
    sub.add_parser("reminders", help="send today's reminders")
    a = ap.parse_args(argv)

    url = os.environ.get("DATABASE_URL", "")
    if not url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2
    try:
        with psycopg.connect(url, row_factory=dict_row, connect_timeout=15) as db:
            if a.cmd == "run":
                fixtures = a.fixtures or os.environ.get("WAYPOINT_FIXTURE_MODE") == "1"
                print(json.dumps(run_daily(db, fixtures=fixtures, dry_run=a.dry_run, only=a.source), indent=2, default=str))
            elif a.cmd == "expire":
                print(json.dumps({**jobs.expire(db), **jobs.retry_auth_deletes(db, jobs.supabase_delete_user)}))
            else:
                print(json.dumps(jobs.reminders(db)))
    except psycopg.OperationalError as e:
        print(f"database unavailable: {type(e).__name__}", file=sys.stderr)
        return 1
    except jobs.QuotaHit:
        print("email quota reached; remaining reminders stay scheduled", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
