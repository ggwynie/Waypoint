import time

import jwt
from cryptography.hazmat.primitives.asymmetric import ec


def test_health_is_public(client):
    assert client.get("/v1/health").json() == {"status": "ok"}
    assert client.get("/v1/ref/tags").status_code == 200


def test_missing_forged_expired_and_wrong_issuer_tokens_are_401(client, make_student, make_token):
    token = make_token
    s = make_student()
    s.setup()
    other_key = ec.generate_private_key(ec.SECP256R1())
    now = int(time.time())
    forged = jwt.encode(
        {"sub": s.id, "aud": "authenticated", "iss": "https://test-project.supabase.co/auth/v1", "exp": now + 60},
        other_key,
        algorithm="ES256",
    )
    bad = [
        {},
        {"Authorization": "Bearer not-a-jwt"},
        {"Authorization": f"Bearer {forged}"},
        {"Authorization": f"Bearer {token(s.id, exp=now - 10)}"},
        {"Authorization": f"Bearer {token(s.id, iss='https://evil.example/auth/v1')}"},
        {"Authorization": f"Bearer {token(s.id, aud='anon')}"},
    ]
    for headers in bad:
        r = client.get("/v1/feed", headers=headers)
        assert r.status_code == 401, headers
        assert r.json()["error"]["code"] == "unauthorized"


def test_consent_gate_before_setup(client, make_student):
    s = make_student()
    assert client.get("/v1/me", headers=s.h).json()["error"]["code"] == "profile_missing"
    r = client.get("/v1/feed", headers=s.h)
    assert r.status_code == 403 and r.json()["error"]["code"] == "consent_required"


def test_setup_creates_profile_with_origin(client, make_student):
    s = make_student()
    me = s.setup()
    assert me["email"] == s.email
    assert me["origin"] == {"lat": -6.244, "lng": 106.799}
    assert me["campus"] == {"lat": -6.168, "lng": 106.789}
    assert me["tags"] == ["software", "python"]
    assert me["is_admin"] is False
    assert "daily_digest" not in me


def test_setup_validation_errors(client, make_student):
    s = make_student()
    base = {"semester": 5, "major_id": 1, "consent_version": "v1", "distance_origin": "home", "home_district_code": "3171010"}
    cases = [
        ({**base, "semester": 15}, "semester"),
        ({**base, "radius_km": 0}, "radius_km"),
        ({**base, "home_district_code": None}, "home_district_code"),
        ({**base, "tags": ["not-a-tag"]}, "tags"),
        ({**base, "major_id": 999}, "major_id"),
        ({**base, "looking_for": []}, "looking_for"),
        ({**base, "role": "admin"}, "role"),
    ]
    for body, field in cases:
        r = client.put("/v1/me", json=body, headers=s.h)
        assert r.status_code == 422, (body, r.text)
        err = r.json()["error"]
        assert err["code"] == "validation_failed"
        assert any(d["field"] == field for d in err["details"]), err


def test_put_needs_consent_version(client, make_student):
    s = make_student()
    r = client.put("/v1/me", json={"semester": 5, "major_id": 1, "home_district_code": "3171010"}, headers=s.h)
    assert r.status_code == 422


def test_patch_updates_and_rejects_nulls(client, make_student):
    s = make_student()
    s.setup()
    r = client.patch("/v1/me", json={"radius_km": 40, "theme": "light"}, headers=s.h)
    assert r.status_code == 200 and r.json()["radius_km"] == 40 and r.json()["theme"] == "light"
    assert client.patch("/v1/me", json={"semester": None}, headers=s.h).status_code == 422
    r = client.patch("/v1/me", json={"distance_origin": "campus"}, headers=s.h)
    assert r.json()["origin"] == {"lat": -6.168, "lng": 106.789}


def test_email_off_cancels_pending_email_reminders(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    lid = make_listing(days=20)
    client.post(f"/v1/saved/{lid}", headers=s.h)
    client.patch("/v1/me", json={"email_reminders": False}, headers=s.h)
    rows = sql("select channel, status from app.reminders where profile_id = %s", (s.id,))
    assert {r["status"] for r in rows if r["channel"] == "email"} == {"cancelled"}
    assert {r["status"] for r in rows if r["channel"] == "in_app"} == {"scheduled"}


def test_export_returns_all_user_data(client, make_student):
    s = make_student()
    s.setup()
    data = client.get("/v1/me?export=1", headers=s.h).json()
    assert set(data) >= {
        "profile",
        "saved_items",
        "reminders",
        "feedback_events",
        "hidden_items",
        "impressions",
        "relevance_ratings",
        "submissions",
    }


def test_delete_account_needs_email_and_removes_rows(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    lid = make_listing()
    client.post(f"/v1/saved/{lid}", headers=s.h)
    client.post("/v1/feedback", json={"opportunity_id": lid, "kind": "not_relevant"}, headers=s.h)
    client.post("/v1/pilot/join", json={"pilot_consent_version": "pilot-2026-12-v1"}, headers=s.h)
    wrong = client.request("DELETE", "/v1/me", json={"confirm_email": "nope@example.com"}, headers=s.h)
    assert wrong.status_code == 422 and wrong.json()["error"]["details"][0]["field"] == "confirm_email"
    r = client.request("DELETE", "/v1/me", json={"confirm_email": s.email.upper()}, headers=s.h)
    assert r.status_code == 204
    for table in ("profiles", "profile_tags", "saved_items", "reminders", "feedback_events", "hidden_items", "pilot_participants"):
        col = "id" if table == "profiles" else "profile_id"
        assert sql(f"select count(*) as n from app.{table} where {col} = %s", (s.id,))[0]["n"] == 0, table  # noqa: S608
    actions = [r["action"] for r in sql("select action from app.audit_log where entity_id = %s order by at", (s.id,))]
    assert actions == ["account_deleted", "auth_delete_pending"]


def test_shared_demo_account_cannot_be_deleted(client, make_student, monkeypatch):
    from waypoint_api import config

    s = make_student()
    s.setup()
    monkeypatch.setenv("DEMO_ACCOUNT_EMAIL", s.email.upper())
    config.settings.cache_clear()
    try:
        r = client.request("DELETE", "/v1/me", json={"confirm_email": s.email}, headers=s.h)
    finally:
        monkeypatch.delenv("DEMO_ACCOUNT_EMAIL")
        config.settings.cache_clear()
    assert r.status_code == 403 and r.json()["error"]["code"] == "forbidden"
    assert client.get("/v1/me", headers=s.h).status_code == 200
