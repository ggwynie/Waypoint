from datetime import date, timedelta


def body(**kw):
    return {
        "title": "Campus UI/UX Sprint",
        "category": "competition",
        "organizer": "Campus design club",
        "source_url": "https://instagram.example/p/123",
        "registration_deadline": (date.today() + timedelta(days=20)).isoformat(),
        "mode": "online",
    } | kw


def make_admin(student, sql):
    sql("insert into app.admins (profile_id) values (%s)", (student.id,))


def test_submit_and_list_mine(client, make_student):
    s = make_student()
    s.setup()
    r = client.post("/v1/submissions", json=body(), headers=s.h)
    assert r.status_code == 201 and r.json()["status"] == "pending"
    assert [x["title"] for x in client.get("/v1/submissions/mine", headers=s.h).json()] == ["Campus UI/UX Sprint"]


def test_submit_validation(client, make_student):
    s = make_student()
    s.setup()
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    assert client.post("/v1/submissions", json=body(registration_deadline=yesterday), headers=s.h).status_code == 422
    assert client.post("/v1/submissions", json=body(source_url="javascript:alert(1)"), headers=s.h).status_code == 422
    assert client.post("/v1/submissions", json=body(district_code="3171010"), headers=s.h).status_code == 422
    assert client.post("/v1/submissions", json=body(title="x"), headers=s.h).status_code == 422


def test_submit_duplicate_and_daily_limit(client, make_student, make_listing):
    s = make_student()
    s.setup()
    lid = make_listing("Campus UI UX Sprint 2026", category="competition")
    r = client.post("/v1/submissions", json=body(), headers=s.h)
    assert r.status_code == 409 and r.json()["error"]["details"][0]["opportunity_id"] == lid
    for title in ("Robotics league", "Essay prize", "Startup pitch day", "Data hackathon", "Poster contest"):
        assert client.post("/v1/submissions", json=body(title=title), headers=s.h).status_code == 201
    r = client.post("/v1/submissions", json=body(title="Debate tournament"), headers=s.h)
    assert (
        r.status_code == 429 and r.json()["error"]["message"] == "You've sent 5 today. Try again tomorrow." and "Retry-After" in r.headers
    )


def test_submissions_are_private(client, make_student):
    a, b = make_student(), make_student()
    a.setup()
    b.setup()
    client.post("/v1/submissions", json=body(), headers=a.h)
    assert client.get("/v1/submissions/mine", headers=b.h).json() == []


def test_non_admin_gets_403_on_every_admin_route(client, make_student):
    s = make_student()
    s.setup()
    calls = [
        ("get", "/v1/admin/queue", None),
        ("get", "/v1/admin/sources", None),
        ("get", "/v1/admin/runs", None),
        ("get", "/v1/admin/metrics", None),
        ("patch", "/v1/admin/sources/10", {"status": "disabled"}),
        ("post", "/v1/admin/opportunities/00000000-0000-0000-0000-000000000000/approve", {}),
        ("post", "/v1/admin/opportunities/00000000-0000-0000-0000-000000000000/reject", {"reason": "nope"}),
        ("post", "/v1/admin/submissions/00000000-0000-0000-0000-000000000000/approve", {}),
        ("post", "/v1/admin/submissions/00000000-0000-0000-0000-000000000000/reject", {"reason": "nope"}),
    ]
    for method, path, payload in calls:
        r = client.request(method.upper(), path, json=payload, headers=s.h)
        assert r.status_code == 403 and r.json()["error"]["message"] == "Forbidden.", path


def test_admin_approves_submission_into_feed(client, make_student, sql):
    student, admin = make_student(), make_student()
    student.setup()
    admin.setup()
    make_admin(admin, sql)
    client.post("/v1/submissions", json=body(), headers=student.h)
    queue = client.get("/v1/admin/queue", headers=admin.h).json()
    assert queue[0]["kind"] == "submission" and "student_submission" in queue[0]["reasons"]
    r = client.post(
        f"/v1/admin/submissions/{queue[0]['id']}/approve", json={"requirements": "Teams of 2-3", "fee": "Free"}, headers=admin.h
    )
    assert r.status_code == 204
    item = client.get("/v1/feed", headers=student.h).json()[0]
    assert item["title"] == "Campus UI/UX Sprint" and item["trust_level"] == "reviewed" and item["fee"] == "Free"
    assert client.get("/v1/submissions/mine", headers=student.h).json()[0]["status"] == "approved"
    assert sql("select action from app.audit_log where actor_id = %s", (admin.id,))[0]["action"] == "submission_approved"
    assert client.post(f"/v1/admin/submissions/{queue[0]['id']}/approve", json={}, headers=admin.h).status_code == 404


def test_admin_reject_needs_reason_and_is_audited(client, make_student, make_listing, sql):
    admin = make_student()
    admin.setup()
    make_admin(admin, sql)
    lid = make_listing(status="needs_review")
    assert client.post(f"/v1/admin/opportunities/{lid}/reject", json={}, headers=admin.h).status_code == 422
    assert client.post(f"/v1/admin/opportunities/{lid}/reject", json={"reason": "Not a real event"}, headers=admin.h).status_code == 204
    assert sql("select status::text as s from app.opportunities where id = %s", (lid,))[0]["s"] == "rejected"
    assert sql("select details->>'reason' as r from app.audit_log where entity_id = %s", (lid,))[0]["r"] == "Not a real event"


def test_admin_approve_opportunity_publishes_with_trust(client, make_student, make_listing, sql):
    admin = make_student()
    admin.setup()
    make_admin(admin, sql)
    lid = make_listing(status="needs_review", trust="reviewed")
    assert lid in [q["id"] for q in client.get("/v1/admin/queue", headers=admin.h).json()]
    assert (
        client.post(
            f"/v1/admin/opportunities/{lid}/approve", json={"requirements": "Semester 5+", "fee": None}, headers=admin.h
        ).status_code
        == 204
    )
    row = sql("select status::text as s, trust_level::text as t, requirements from app.opportunities where id = %s", (lid,))[0]
    assert row == {"s": "published", "t": "reviewed", "requirements": "Semester 5+"}


def test_admin_sources(client, make_student, sql):
    admin = make_student()
    admin.setup()
    make_admin(admin, sql)
    rows = client.get("/v1/admin/sources", headers=admin.h).json()
    assert {r["id"] for r in rows} >= {10, 11, 12, 13, 14, 15}
    assert client.patch("/v1/admin/sources/10", json={"status": "disabled"}, headers=admin.h).status_code == 204
    assert client.patch("/v1/admin/sources/10", json={"status": "blocked"}, headers=admin.h).status_code == 422
    sql("update app.sources set status = 'blocked' where id = 11")
    assert client.patch("/v1/admin/sources/11", json={"status": "ok"}, headers=admin.h).status_code == 409
    assert client.patch("/v1/admin/sources/999", json={"status": "ok"}, headers=admin.h).status_code == 404
    metrics = client.get("/v1/admin/metrics", headers=admin.h).json()
    assert metrics["relevance"]["students"] is None
