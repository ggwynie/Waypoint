def test_join_is_idempotent_and_shows_on_me(client, make_student, sql):
    s = make_student()
    s.setup()
    assert client.get("/v1/me", headers=s.h).json()["pilot"] is None
    r = client.post("/v1/pilot/join", json={"pilot_consent_version": "pilot-2026-12-v1"}, headers=s.h)
    assert r.status_code == 200 and r.json()["pilot"]["keep_account"] is False
    first = r.json()["pilot"]["joined_at"]
    again = client.post("/v1/pilot/join", json={"pilot_consent_version": "pilot-2026-12-v2"}, headers=s.h).json()["pilot"]
    assert again["joined_at"] == first and again["pilot_consent_version"] == "pilot-2026-12-v2"
    assert sql("select count(*) as n from app.pilot_participants where profile_id = %s", (s.id,))[0]["n"] == 1


def test_keep_account_needs_a_joined_pilot(client, make_student):
    s = make_student()
    s.setup()
    assert client.patch("/v1/pilot/me", json={"keep_account": True}, headers=s.h).status_code == 404
    client.post("/v1/pilot/join", json={"pilot_consent_version": "pilot-2026-12-v1"}, headers=s.h)
    r = client.patch("/v1/pilot/me", json={"keep_account": True}, headers=s.h)
    assert r.status_code == 200 and r.json()["pilot"]["keep_account"] is True


def test_join_validates_and_needs_consented_profile(client, make_student):
    s = make_student()
    assert client.post("/v1/pilot/join", json={"pilot_consent_version": "pilot-2026-12-v1"}, headers=s.h).status_code == 403
    s.setup()
    for bad in ({"pilot_consent_version": "yes"}, {"pilot_consent_version": "pilot-2026-12-v1", "phone": "0812"}, {}):
        assert client.post("/v1/pilot/join", json=bad, headers=s.h).status_code == 422
    assert client.post("/v1/pilot/join", json={"pilot_consent_version": "pilot-2026-12-v1"}).status_code == 401
