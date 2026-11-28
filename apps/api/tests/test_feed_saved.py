from waypoint_api.routes.saved import link_token


def test_feed_ranks_and_filters(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    near = make_listing("Near internship", lat=-6.2440, lng=106.7990)
    far = make_listing("Far internship", lat=-6.6, lng=106.8)
    online = make_listing("Online competition", category="competition", mode="online")
    blocked = make_listing("Senior internship", min_semester=7)
    make_listing("Waiting for review", status="needs_review")
    make_listing("Old one", status="expired")
    expired_but_published = make_listing("Deadline passed")
    sql("update app.opportunities set registration_deadline = now() - interval '1 hour' where id = %s", (expired_but_published,))

    items = client.get("/v1/feed", headers=s.h).json()
    ids = [x["id"] for x in items]
    assert set(ids) == {near, far, online, blocked}
    assert ids[-1] == blocked
    assert ids.index(far) > ids.index(near) and ids.index(far) > ids.index(online)
    by = {x["id"]: x for x in items}
    assert by[blocked]["block_reason"] == "For semester 7 and up. You are in semester 5."
    assert by[far]["in_radius"] is False and "outside your radius" in by[far]["why"]
    assert by[online]["distance_km"] is None
    for x in items:
        assert abs(sum(p["points"] for p in x["fit_parts"]) - x["fit"]) <= 1
        assert [p["key"] for p in x["fit_parts"]] == ["major", "match", "distance", "prep_time", "trust"]
    assert by[near]["source_host"] == "example.org"


def test_feed_category_and_search(client, make_student, make_listing):
    s = make_student()
    s.setup()
    a = make_listing("Data Analytics Workshop", category="seminar")
    make_listing("Frontend Developer Intern")
    assert [x["id"] for x in client.get("/v1/feed?category=seminar", headers=s.h).json()] == [a]
    assert [x["id"] for x in client.get("/v1/feed?q=analytics", headers=s.h).json()] == [a]
    assert client.get("/v1/feed?q=100%25_sure", headers=s.h).json() == []
    assert client.get("/v1/feed?category=jobs", headers=s.h).status_code == 422


def test_semester_change_moves_item_to_group_c(client, make_student, make_listing):
    s = make_student()
    s.setup(semester=5)
    a = make_listing("Semester five plus", min_semester=5)
    b = make_listing("Open to all", min_semester=1, days=40)
    assert client.get("/v1/feed", headers=s.h).json()[0]["id"] == a
    client.patch("/v1/me", json={"semester": 4}, headers=s.h)
    items = client.get("/v1/feed", headers=s.h).json()
    assert [x["id"] for x in items] == [b, a]
    assert items[1]["eligible"] is False


def test_one_opportunity_404_and_410(client, make_student, make_listing):
    s = make_student()
    s.setup()
    ok = make_listing()
    closed = make_listing(status="expired")
    review = make_listing(status="needs_review")
    assert client.get(f"/v1/opportunities/{ok}", headers=s.h).status_code == 200
    assert client.get(f"/v1/opportunities/{closed}", headers=s.h).json()["error"]["code"] == "gone"
    assert client.get(f"/v1/opportunities/{review}", headers=s.h).status_code == 404
    assert client.get("/v1/opportunities/not-a-uuid", headers=s.h).status_code == 404


def test_save_creates_reminders_and_is_idempotent(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    lid = make_listing(days=10)
    r = client.post(f"/v1/saved/{lid}", headers=s.h)
    assert r.status_code == 201 and r.json()["first_reminder_on"]
    assert client.post(f"/v1/saved/{lid}", headers=s.h).status_code == 409
    rows = sql("select offset_days, channel from app.reminders where profile_id = %s order by offset_days, channel", (s.id,))
    assert [(r["offset_days"], r["channel"]) for r in rows] == [
        (1, "email"),
        (1, "in_app"),
        (3, "email"),
        (3, "in_app"),
        (7, "email"),
        (7, "in_app"),
    ]
    saved = client.get("/v1/saved", headers=s.h).json()
    assert saved[0]["opportunity"]["id"] == lid and saved[0]["opportunity"]["is_saved"] is True
    assert len(client.get("/v1/reminders", headers=s.h).json()) == 6


def test_save_close_deadline_skips_past_offsets(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    lid = make_listing(days=2)
    client.post(f"/v1/saved/{lid}", headers=s.h)
    assert {r["offset_days"] for r in sql("select offset_days from app.reminders where profile_id = %s", (s.id,))} <= {1}


def test_save_unknown_and_closed(client, make_student, make_listing):
    s = make_student()
    s.setup()
    assert client.post(f"/v1/saved/{make_listing(status='needs_review')}", headers=s.h).status_code == 404
    assert client.post(f"/v1/saved/{make_listing(status='expired')}", headers=s.h).status_code == 410
    assert client.post("/v1/saved/abc", headers=s.h).status_code == 404


def test_unsave_mute_unmute(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    lid = make_listing(days=20)
    client.post(f"/v1/saved/{lid}", headers=s.h)
    assert client.patch(f"/v1/saved/{lid}", json={"muted": True, "found_timing": "late"}, headers=s.h).status_code == 204
    assert {r["status"] for r in sql("select status from app.reminders where profile_id = %s", (s.id,))} == {"cancelled"}
    client.patch(f"/v1/saved/{lid}", json={"muted": False}, headers=s.h)
    assert {r["status"] for r in sql("select status from app.reminders where profile_id = %s", (s.id,))} == {"scheduled"}
    assert client.get("/v1/saved", headers=s.h).json()[0]["found_timing"] == "late"
    assert client.patch(f"/v1/saved/{lid}", json={"outcome": "won"}, headers=s.h).status_code == 422
    assert client.delete(f"/v1/saved/{lid}", headers=s.h).status_code == 204
    assert {r["status"] for r in sql("select status from app.reminders where profile_id = %s", (s.id,))} == {"cancelled"}
    assert client.delete(f"/v1/saved/{lid}", headers=s.h).status_code == 404


def test_cross_user_rows_are_404(client, make_student, make_listing):
    a, b = make_student(), make_student()
    a.setup()
    b.setup()
    lid = make_listing()
    client.post(f"/v1/saved/{lid}", headers=a.h)
    assert client.patch(f"/v1/saved/{lid}", json={"muted": True}, headers=b.h).status_code == 404
    assert client.delete(f"/v1/saved/{lid}", headers=b.h).status_code == 404
    assert client.get("/v1/saved", headers=b.h).json() == []
    assert client.get("/v1/reminders", headers=b.h).json() == []


def test_reminder_open_link(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    lid = make_listing(days=20)
    client.post(f"/v1/saved/{lid}", headers=s.h)
    rid = sql("select id::text as id from app.reminders where profile_id = %s limit 1", (s.id,))[0]["id"]
    assert client.post(f"/v1/reminders/{rid}/opened?t={'0' * 64}").status_code == 404
    assert client.post(f"/v1/reminders/{rid}/opened?t={link_token(rid)}").status_code == 204
    assert sql("select opened_at is not null as opened from app.reminders where id = %s", (rid,))[0]["opened"]


def test_not_relevant_hides_lowers_weight_and_undo(client, make_student, make_listing):
    s = make_student()
    s.setup()
    lid = make_listing()
    other = make_listing("Another software role", days=20)
    before = {x["id"]: x["fit"] for x in client.get("/v1/feed", headers=s.h).json()}
    assert client.post("/v1/feedback", json={"opportunity_id": lid, "kind": "not_relevant"}, headers=s.h).status_code == 204
    after = {x["id"]: x["fit"] for x in client.get("/v1/feed", headers=s.h).json()}
    assert lid not in after and after[other] < before[other]
    assert client.get("/v1/me", headers=s.h).json()["learned"][0] == {
        **client.get("/v1/me", headers=s.h).json()["learned"][0],
        "tag": "software",
        "weight": 0.8,
    }
    client.post("/v1/feedback", json={"opportunity_id": lid, "kind": "undo_not_relevant"}, headers=s.h)
    restored = {x["id"]: x["fit"] for x in client.get("/v1/feed", headers=s.h).json()}
    assert restored == before
    client.post("/v1/feedback", json={"opportunity_id": lid, "kind": "not_relevant"}, headers=s.h)
    assert client.delete("/v1/feedback/learned", headers=s.h).status_code == 204
    assert client.get("/v1/me", headers=s.h).json()["learned"] == []


def test_impressions_and_ratings(client, make_student, make_listing, sql):
    s = make_student()
    s.setup()
    lid = make_listing(days=12)
    assert client.post("/v1/impressions", json={"opportunity_id": lid}, headers=s.h).status_code == 204
    assert client.post("/v1/impressions", json={"opportunity_id": lid}, headers=s.h).status_code == 204
    assert sql("select days_left_at_first_seen from app.impressions where profile_id = %s", (s.id,))[0]["days_left_at_first_seen"] in (
        11,
        12,
    )
    assert client.post("/v1/ratings", json={"opportunity_id": lid, "rank_position": 6, "relevant": True}, headers=s.h).status_code == 422
    assert client.post("/v1/ratings", json={"opportunity_id": lid, "rank_position": 1, "relevant": True}, headers=s.h).status_code == 204


def test_feed_rate_limit(client, make_student):
    s = make_student()
    s.setup()
    codes = [client.get("/v1/feed", headers=s.h).status_code for _ in range(61)]
    assert codes[:60] == [200] * 60 and codes[60] == 429
