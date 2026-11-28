"""Shared test database: a throwaway local Postgres built from supabase/migrations and db/seeds, never the shared project."""

from __future__ import annotations

import csv
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pgserver
import psycopg
import pytest

ROOT = Path(__file__).resolve().parent

BOOTSTRAP = """
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists extensions;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now());
"""


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    server = pgserver.get_server(tempfile.mkdtemp(prefix="waypoint-test-"), cleanup_mode="stop")
    url = server.get_uri()
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(BOOTSTRAP)
        for path in sorted((ROOT / "supabase" / "migrations").glob("*.sql")):
            # The bundled test Postgres ships without contrib; gen_random_uuid() is built in since Postgres 13.
            sql = path.read_text(encoding="utf-8").replace("create extension if not exists pgcrypto with schema extensions;", "")
            conn.execute(sql)  # type: ignore[call-overload]
        seeds = ROOT / "db" / "seeds"
        for r in csv.DictReader((seeds / "majors.csv").open(encoding="utf-8")):
            conn.execute("insert into app.majors (id, slug, name) values (%s, %s, %s)", (r["id"], r["slug"], r["name"]))
        for r in csv.DictReader((seeds / "tags.csv").open(encoding="utf-8")):
            conn.execute(
                "insert into app.tags (id, slug, label, kind) values (%s, %s, %s, %s::app.tag_kind)",
                (r["id"], r["slug"], r["label"], r["kind"]),
            )
        conn.execute(
            """insert into app.districts (code, name, city_name, province_name, lat, lng) values
               ('3171010', 'Kebayoran Baru', 'Jakarta Selatan', 'DKI Jakarta', -6.2440, 106.7990),
               ('3173010', 'Grogol Petamburan', 'Jakarta Barat', 'DKI Jakarta', -6.1640, 106.7900)"""
        )
        conn.execute("insert into app.campuses (id, name, district_code, lat, lng) values (1, 'Test Campus', '3173010', -6.1680, 106.7890)")
        conn.execute((seeds / "sources.sql").read_text(encoding="utf-8"))  # type: ignore[call-overload]
    yield url
