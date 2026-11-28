"""Load reference data into schema app. Idempotent: rows are upserted by primary key.

  uv run python db/seeds/load.py            # dry run: counts only
  uv run python db/seeds/load.py --yes      # write

districts.csv and campuses.csv load only when present (real coordinates from an approved dataset; see README in this folder).
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
from pathlib import Path

import psycopg

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def rows(name: str) -> list[dict[str, str]]:
    path = HERE / name
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def database_url() -> str:
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())
    if not os.environ.get("DATABASE_URL"):
        sys.exit("DATABASE_URL is not set.")
    return os.environ["DATABASE_URL"]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--yes", action="store_true")
    a = ap.parse_args()
    majors, tags, districts, campuses = rows("majors.csv"), rows("tags.csv"), rows("districts.csv"), rows("campuses.csv")
    print(f"majors {len(majors)}, tags {len(tags)}, districts {len(districts)}, campuses {len(campuses)}, sources.sql")
    if not a.yes:
        print("Dry run. Pass --yes to write.")
        return
    with psycopg.connect(database_url(), connect_timeout=15) as conn, conn.transaction():
        conn.cursor().executemany(
            "insert into app.majors (id, slug, name) values (%(id)s, %(slug)s, %(name)s) on conflict (id) do update set slug = excluded.slug, name = excluded.name",
            majors,
        )
        conn.cursor().executemany(
            "insert into app.tags (id, slug, label, kind) values (%(id)s, %(slug)s, %(label)s, %(kind)s::app.tag_kind)"
            " on conflict (id) do update set slug = excluded.slug, label = excluded.label, kind = excluded.kind",
            tags,
        )
        if districts:
            conn.cursor().executemany(
                "insert into app.districts (code, name, city_name, province_name, lat, lng) values (%(code)s, %(name)s, %(city_name)s, %(province_name)s, %(lat)s, %(lng)s)"
                " on conflict (code) do update set name = excluded.name, city_name = excluded.city_name, province_name = excluded.province_name, lat = excluded.lat, lng = excluded.lng",
                districts,
            )
        if campuses:
            conn.cursor().executemany(
                "insert into app.campuses (id, name, district_code, lat, lng) values (%(id)s, %(name)s, %(district_code)s, %(lat)s, %(lng)s)"
                " on conflict (id) do update set name = excluded.name, district_code = excluded.district_code, lat = excluded.lat, lng = excluded.lng",
                campuses,
            )
        conn.execute((HERE / "sources.sql").read_text(encoding="utf-8"))  # type: ignore[call-overload]  # reviewed repo file
    print("Loaded.")


if __name__ == "__main__":
    main()
