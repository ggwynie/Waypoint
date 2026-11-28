"""API tests run against a throwaway local Postgres built from supabase/migrations, never the shared project."""

from __future__ import annotations

import os
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from psycopg.rows import dict_row

ISSUER_BASE = "https://test-project.supabase.co"
PRIVATE_KEY = ec.generate_private_key(ec.SECP256R1())


class FakeKey:
    key = PRIVATE_KEY.public_key()


class FakeJwks:
    def get_signing_key_from_jwt(self, token: str) -> FakeKey:
        return FakeKey()


@pytest.fixture(scope="session")
def app(database_url: str) -> Any:
    os.environ.update(
        DATABASE_URL=database_url,
        SUPABASE_URL=ISSUER_BASE,
        SUPABASE_JWKS_URL=f"{ISSUER_BASE}/auth/v1/.well-known/jwks.json",
        SUPABASE_SERVICE_ROLE_KEY="",
        WEB_ORIGIN="http://localhost:3100",
        REMINDER_LINK_HMAC_KEY="test-hmac-key-for-links",
    )
    from waypoint_api import auth, config, db

    config.settings.cache_clear()
    db.pool.cache_clear()
    auth.jwks.cache_clear()
    auth.jwks = lambda: FakeJwks()  # type: ignore[assignment]
    from waypoint_api.main import app as fastapi_app

    return fastapi_app


@pytest.fixture
def client(app: Any, database_url: str) -> Iterator[Any]:
    from fastapi.testclient import TestClient
    from waypoint_api.ratelimit import limiter

    limiter.reset()
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(
            """truncate app.audit_log, app.admins, app.submissions, app.relevance_ratings, app.impressions, app.hidden_items,
               app.feedback_events, app.reminders, app.saved_items, app.profile_tags, app.profiles, app.opportunity_tags,
               app.opportunity_sources, app.extractions, app.raw_pages, app.opportunities, app.pipeline_runs, auth.users cascade"""
        )
    with TestClient(app) as c:
        yield c


def token(uid: str, email: str = "", **claims: Any) -> str:
    now = int(time.time())
    body = {"sub": uid, "email": email, "aud": "authenticated", "iss": f"{ISSUER_BASE}/auth/v1", "iat": now, "exp": now + 600} | claims
    return jwt.encode(body, PRIVATE_KEY, algorithm="ES256")


class Student:
    def __init__(self, client: Any, database_url: str, email: str) -> None:
        self.id = str(uuid.uuid4())
        self.email = email
        self.client = client
        with psycopg.connect(database_url, autocommit=True) as conn:
            conn.execute("insert into auth.users (id, email) values (%s, %s)", (self.id, email))

    @property
    def h(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {token(self.id, self.email)}"}

    def setup(self, **overrides: Any) -> Any:
        body = {
            "display_name": "Rani",
            "semester": 5,
            "major_id": 1,
            "campus_id": 1,
            "home_district_code": "3171010",
            "distance_origin": "home",
            "radius_km": 25,
            "looking_for": ["internship", "seminar", "call_for_papers", "competition"],
            "tags": ["software", "python"],
            "consent_version": "2026-11-v1",
        } | overrides
        r = self.client.put("/v1/me", json=body, headers=self.h)
        assert r.status_code == 200, r.text
        return r.json()


@pytest.fixture
def make_student(client: Any, database_url: str) -> Any:
    n = iter(range(1000))
    return lambda: Student(client, database_url, f"student{next(n)}@example.com")


@pytest.fixture
def make_listing(database_url: str) -> Any:
    def make(
        title: str = "Frontend Developer Intern",
        category: str = "internship",
        mode: str = "onsite",
        days: int = 14,
        lat: float | None = -6.2000,
        lng: float | None = 106.8000,
        status: str = "published",
        trust: str = "official",
        majors: list[int] | None = None,
        min_semester: int = 1,
        topics: tuple[str, ...] = ("software",),
        skills: tuple[str, ...] = ("python",),
        organizer: str | None = None,
    ) -> str:
        deadline = datetime.now(UTC) + timedelta(days=days)
        if mode == "online":
            lat = lng = None
        with psycopg.connect(database_url, autocommit=True, row_factory=dict_row) as conn:
            row = conn.execute(
                """insert into app.opportunities (title, category, organizer, mode, lat, lng, registration_deadline, summary, eligible_major_ids,
                     min_semester, trust_level, status, primary_source_url, last_verified_at, dedupe_key)
                   values (%s, %s::app.category, %s, %s::app.opportunity_mode, %s, %s, %s, 'Summary', %s, %s, %s::app.trust_level,
                     %s::app.opportunity_status, 'https://example.org/listing', now(), %s) returning id::text as id""",
                (
                    title,
                    category,
                    organizer or f"Org {title}",
                    mode,
                    lat,
                    lng,
                    deadline,
                    majors,
                    min_semester,
                    trust,
                    status,
                    f"k|{uuid.uuid4()}",
                ),
            ).fetchone()
            assert row is not None
            for slug in topics:
                conn.execute("insert into app.opportunity_tags select %s, id, 'topic' from app.tags where slug = %s", (row["id"], slug))
            for slug in skills:
                conn.execute(
                    "insert into app.opportunity_tags select %s, id, 'required_skill' from app.tags where slug = %s", (row["id"], slug)
                )
        return row["id"]

    return make


@pytest.fixture
def sql(database_url: str) -> Any:
    def run(query: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        with psycopg.connect(database_url, autocommit=True, row_factory=dict_row) as conn:
            cur = conn.execute(query, params)  # type: ignore[call-overload]
            return cur.fetchall() if cur.description else []

    return run


@pytest.fixture
def make_token() -> Any:
    return token
