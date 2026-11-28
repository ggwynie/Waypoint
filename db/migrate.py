"""Apply supabase/migrations/*.sql in order, recorded in supabase_migrations.schema_migrations (the table the Supabase CLI uses).

uv run python db/migrate.py status
uv run python db/migrate.py show                       # print pending SQL, change nothing
uv run python db/migrate.py mark-applied 20261125000000 # record without running (baseline already on prod)
uv run python db/migrate.py apply --yes                # run pending files, one transaction each
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "supabase" / "migrations"


def load_env() -> str:
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())
    url = os.environ.get("DATABASE_URL", "")
    if not url:
        sys.exit("DATABASE_URL is not set (put it in .env, never in code).")
    return url


def files() -> list[tuple[str, Path]]:
    return sorted((p.name.split("_", 1)[0], p) for p in MIGRATIONS.glob("*.sql"))


def ensure_table(conn: psycopg.Connection) -> None:
    conn.execute("create schema if not exists supabase_migrations")
    conn.execute(
        "create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)"
    )


def applied(conn: psycopg.Connection) -> set[str]:
    return {r[0] for r in conn.execute("select version from supabase_migrations.schema_migrations").fetchall()}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["status", "show", "mark-applied", "apply"])
    ap.add_argument("version", nargs="?")
    ap.add_argument("--yes", action="store_true", help="required for apply and mark-applied")
    a = ap.parse_args()
    with psycopg.connect(load_env(), autocommit=True, connect_timeout=15) as conn:
        if a.cmd in ("status", "show"):
            exists = conn.execute("select to_regclass('supabase_migrations.schema_migrations') is not null").fetchone()
            done = applied(conn) if exists and exists[0] else set()
            for v, p in files():
                mark = "applied" if v in done else "pending"
                print(f"{mark:8} {p.name}")
                if a.cmd == "show" and v not in done:
                    print(p.read_text(encoding="utf-8"))
            return
        if not a.yes:
            sys.exit("Refusing to change the database without --yes.")
        ensure_table(conn)
        if a.cmd == "mark-applied":
            match = [p for v, p in files() if v == a.version]
            if not match:
                sys.exit(f"No migration {a.version}")
            conn.execute(
                "insert into supabase_migrations.schema_migrations (version, name) values (%s, %s) on conflict do nothing",
                (a.version, match[0].stem.split("_", 1)[1]),
            )
            print("marked", match[0].name)
            return
        done = applied(conn)
        for v, p in files():
            if v in done:
                continue
            sql = p.read_text(encoding="utf-8")
            with conn.transaction():
                conn.execute(sql)  # type: ignore[call-overload]  # reviewed file from the repo, not user input
                conn.execute(
                    "insert into supabase_migrations.schema_migrations (version, name, statements) values (%s, %s, %s)",
                    (v, p.stem.split("_", 1)[1], [sql]),
                )
            print("applied", p.name)


if __name__ == "__main__":
    main()
