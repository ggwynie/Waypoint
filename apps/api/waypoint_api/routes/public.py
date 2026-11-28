"""Public routes: health and reference lists (§ 10)."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Query

from ..db import Db, pool
from ..errors import ApiError

router = APIRouter(tags=["public"])


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/health/ready")
def ready() -> dict[str, str]:
    try:
        with pool().connection(timeout=5) as conn:
            conn.execute("select 1")
    except Exception as e:
        raise ApiError(503, "internal", "Database not reachable.") from e
    return {"status": "ready"}


@router.get("/ref/majors")
def majors(db: Db) -> list[dict[str, Any]]:
    return db.execute("select id, slug, name from app.majors order by name").fetchall()


@router.get("/ref/campuses")
def campuses(db: Db) -> list[dict[str, Any]]:
    return db.execute("select id, name, district_code, lat::float8 as lat, lng::float8 as lng from app.campuses order by name").fetchall()


@router.get("/ref/districts")
def districts(db: Db, city: Annotated[str | None, Query(max_length=80)] = None) -> list[dict[str, Any]]:
    return db.execute(
        """select code, name, city_name, province_name, lat::float8 as lat, lng::float8 as lng from app.districts
           where %(city)s::text is null or city_name = %(city)s order by province_name, city_name, name""",
        {"city": city},
    ).fetchall()


@router.get("/ref/tags")
def tags(db: Db) -> list[dict[str, Any]]:
    return db.execute("select id, slug, label, kind::text as kind from app.tags order by kind, id").fetchall()
