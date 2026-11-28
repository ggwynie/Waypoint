import json
from datetime import UTC, datetime

import httpx
import pytest
from waypoint_pipeline.clean import detail_links
from waypoint_pipeline.extract import MAX_CALLS_PER_RUN, PROMPT, BudgetSpent, Deferred, Extractor, user_message
from waypoint_pipeline.fetch import Blocked, Fetcher, FetchError, NotAllowed
from waypoint_pipeline.validate import check_item, dates_in

PUBLIC_IP = [(0, 0, 0, "", ("93.184.216.34", 443))]
NOW = datetime(2026, 11, 28, 3, 0, tzinfo=UTC)
HTML = "<html><body><main><h1>Lomba UI/UX Nasional</h1></main></body></html>"


def fetcher(handler, hosts=("example.ac.id",), resolver=None):
    sleeps: list[float] = []
    f = Fetcher(
        frozenset(hosts),
        client=httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False),
        resolver=resolver or (lambda host, port: PUBLIC_IP),
        sleep=sleeps.append,
    )
    return f, sleeps


def ok_handler(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/robots.txt":
        return httpx.Response(200, text="User-agent: *\nDisallow: /private/\n")
    return httpx.Response(200, text=HTML, headers={"content-type": "text/html; charset=utf-8"})


class TestFetch:
    def test_fetches_allowed_host_and_waits_between_requests(self):
        f, sleeps = fetcher(ok_handler)
        assert "Lomba" in f.page("https://example.ac.id/lomba").html
        f.page("https://example.ac.id/lomba-2")
        assert sleeps and all(0 < s <= 2.0 for s in sleeps)

    def test_other_host_and_bad_scheme_are_refused(self):
        f, _ = fetcher(ok_handler)
        for url in ("https://evil.example.com/x", "ftp://example.ac.id/x", "https://sub.example.ac.id/x"):
            with pytest.raises(NotAllowed):
                f.page(url)

    @pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "192.168.1.2", "169.254.169.254", "::1"])
    def test_private_and_metadata_addresses_are_refused(self, ip):
        f, _ = fetcher(ok_handler, resolver=lambda host, port: [(0, 0, 0, "", (ip, 443))])
        with pytest.raises(NotAllowed):
            f.page("https://example.ac.id/x")

    def test_redirect_to_another_host_is_refused(self):
        def handler(request):
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            return httpx.Response(302, headers={"location": "https://evil.example.com/steal"})

        f, _ = fetcher(handler)
        with pytest.raises(NotAllowed):
            f.page("https://example.ac.id/x")

    def test_too_many_redirects(self):
        def handler(request):
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            n = int(request.url.params.get("n", "0"))
            return httpx.Response(302, headers={"location": f"https://example.ac.id/x?n={n + 1}"})

        f, _ = fetcher(handler)
        with pytest.raises(FetchError):
            f.page("https://example.ac.id/x")

    def test_robots_disallow_blocks(self):
        f, _ = fetcher(ok_handler)
        with pytest.raises(Blocked):
            f.page("https://example.ac.id/private/list")

    def test_captcha_blocks(self):
        def handler(request):
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            return httpx.Response(200, text='<div class="g-recaptcha"></div>', headers={"content-type": "text/html"})

        f, _ = fetcher(handler)
        with pytest.raises(Blocked):
            f.page("https://example.ac.id/x")

    def test_non_html_and_oversize(self):
        def handler(request):
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            if request.url.path == "/big":
                return httpx.Response(200, content=b"a" * (2 * 1024 * 1024 + 10), headers={"content-type": "text/html"})
            return httpx.Response(200, content=b"%PDF", headers={"content-type": "application/pdf"})

        f, _ = fetcher(handler)
        with pytest.raises(FetchError):
            f.page("https://example.ac.id/file.pdf")
        with pytest.raises(FetchError):
            f.page("https://example.ac.id/big")

    def test_three_403s_block(self):
        def handler(request):
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            return httpx.Response(403, headers={"content-type": "text/html"})

        f, _ = fetcher(handler)
        for _ in range(2):
            with pytest.raises(FetchError):
                f.page("https://example.ac.id/x")
        with pytest.raises(Blocked):
            f.page("https://example.ac.id/x")

    def test_detail_links_stay_on_allowed_hosts(self):
        html = """<nav><a href="/nav-link-should-skip-this-one">Navigation link text here</a></nav>
        <main><a href="/pengumuman/lomba-inovasi-2026">Lomba Inovasi Mahasiswa 2026</a>
        <a href="https://evil.example.com/x">Seminar elsewhere long title</a>
        <a href="/login">Masuk ke akun anda sekarang</a>
        <a href="/pengumuman/lomba-inovasi-2026#top">Lomba Inovasi Mahasiswa 2026</a>
        <a href="/file.pdf">Download the guidebook file</a></main>"""
        assert detail_links(html, "https://example.ac.id/pengumuman/", frozenset({"example.ac.id"})) == [
            "https://example.ac.id/pengumuman/lomba-inovasi-2026"
        ]


PAGE = "Lomba UI/UX Nasional 2026. Penyelenggara: Himpunan Mahasiswa Informatika. Batas pendaftaran 20 Desember 2026. Online via Zoom."


def raw(**kw):
    return {
        "title": "Lomba UI/UX Nasional 2026",
        "category": "competition",
        "organizer": "Himpunan Mahasiswa Informatika",
        "mode": "online",
        "registration_deadline": "2026-12-20",
        "summary": "A national UI/UX design competition for undergraduate students.",
        "topic_tags": ["ui_ux"],
        "required_skill_tags": ["figma"],
        "evidence": {
            "title": "Lomba UI/UX Nasional 2026",
            "registration_deadline": "Batas pendaftaran 20 Desember 2026",
            "organizer": "Himpunan Mahasiswa Informatika",
        },
    } | kw


def check(**kw):
    return check_item(
        raw(**kw),
        PAGE,
        NOW,
        frozenset({"example.ac.id"}),
        {"informatika": 1, "sistem informasi": 2},
        DISTRICTS,
    )


DISTRICTS = {
    "3171010": ("Kebayoran Baru", "Kota Jakarta Selatan", -6.244, 106.799),
    "3273010": ("Coblong", "Kota Bandung", -6.888, 107.613),
    "1101010": ("Kota Baru", "Kabupaten Aceh Selatan", 3.0, 97.4),
    "6371010": ("Kota Baru", "Kota Banjarmasin", -3.3, 114.6),
}


class TestValidate:
    def test_clean_item_has_no_issues(self):
        item, issues = check()
        assert item is not None and issues == [] and item.deadline.isoformat() == "2026-12-20T16:59:59+00:00"

    @pytest.mark.parametrize(
        "change",
        [
            {"registration_deadline": None},
            {"registration_deadline": "2026-02-30"},
            {"registration_deadline": "2026-11-01"},
            {"registration_deadline": "2028-01-01"},
            {"title": ""},
            {"organizer": None},
            {"category": "scholarship"},
            {"topic_tags": ["crypto"]},
            {"detail_url": "https://evil.example.com/x"},
            {"min_semester": 20},
        ],
    )
    def test_l1_rejects(self, change):
        item, issues = check(**change)
        assert item is None and issues and all(i.layer == "L1" for i in issues)

    def test_l2_missing_quote_and_date_mismatch(self):
        item, issues = check(
            evidence={
                "title": "Lomba UI/UX Nasional 2026",
                "registration_deadline": "Batas pendaftaran 21 Desember 2026",
                "organizer": "Not on the page",
            }
        )
        assert item is not None and {i.code for i in issues} == {"l2_failed"} and len(issues) >= 2

    def test_majors_map_or_flag(self):
        item, _ = check(eligible_majors_text=["Informatika", "Sistem Informasi"])
        assert item is not None and item.eligible_major_ids == [1, 2]
        item, issues = check(eligible_majors_text=["Kedokteran"])
        assert item is not None and item.eligible_major_ids is None and issues[0].code == "major_unmapped"

    def test_city_to_district(self):
        item, issues = check(mode="onsite", venue_text="Auditorium, Kebayoran Baru, Jakarta Selatan")
        assert item is not None and item.district_code == "3171010" and item.lat == -6.244 and issues == []
        item, issues = check(mode="onsite", city_text="Bandung")
        assert item is not None and issues[0].code == "city_unmapped"

    def test_unique_kecamatan_name_needs_no_city(self):
        item, issues = check(mode="onsite", venue_text="Aula Barat ITB, Coblong")
        assert item is not None and item.district_code == "3273010" and issues == []

    def test_repeated_kecamatan_name_needs_its_city(self):
        item, issues = check(mode="onsite", venue_text="Gedung Serbaguna, Kota Baru")
        assert item is not None and item.district_code is None and issues[0].code == "city_unmapped"
        item, _ = check(mode="onsite", venue_text="Gedung Serbaguna, Kota Baru, Banjarmasin")
        assert item is not None and item.district_code == "6371010"

    def test_kecamatan_name_must_be_a_whole_word(self):
        item, issues = check(mode="onsite", venue_text="Coblongan Hall")
        assert item is not None and item.district_code is None and issues[0].code == "city_unmapped"

    def test_long_fields_are_clipped_not_copied_whole(self):
        item, _ = check(summary="word " * 200, fee="x" * 150)
        assert item is not None and len(item.summary) <= 400 and item.fee is None

    def test_dates_in_both_languages(self):
        assert {d.isoformat() for d in dates_in("Deadline Dec 9, 2026 or 5 Desember 2026, also 2026-12-07 and 08/12/2026")} == {
            "2026-12-09",
            "2026-12-05",
            "2026-12-07",
            "2026-12-08",
        }


def model_reply(content: str) -> httpx.Response:
    return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})


class TestExtract:
    def make(self, handler, gemini=False):
        return Extractor(
            openrouter_key="test-key",
            openrouter_model="google/gemma-4-31b-it:free",
            gemini_key="g-key" if gemini else "",
            gemini_model="gemini-test" if gemini else "",
            client=httpx.Client(transport=httpx.MockTransport(handler)),
            sleep=lambda s: None,
        )

    def test_prompt_has_only_fixed_rules_and_page_text(self):
        seen = []

        def handler(request):
            seen.append(json.loads(request.content))
            return model_reply('{"items": []}')

        self.make(handler).extract("Page about a seminar")
        msgs = seen[0]["messages"]
        assert [m["role"] for m in msgs] == ["system", "user"]
        assert msgs[0]["content"] == PROMPT and msgs[1]["content"] == user_message("Page about a seminar")
        assert seen[0]["temperature"] == 0 and seen[0]["response_format"] == {"type": "json_object"}
        assert "beasiswa" in PROMPT.lower() and "job vacanc" in PROMPT.lower()

    def test_retry_then_fallback_to_gemini(self):
        calls = []

        def handler(request):
            calls.append(request.url.host)
            if request.url.host == "openrouter.ai":
                return httpx.Response(503)
            return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": '{"items": []}'}]}}]})

        r = self.make(handler, gemini=True).extract("x")
        assert calls == ["openrouter.ai", "openrouter.ai", "generativelanguage.googleapis.com"] and r.model == "gemini/gemini-test"

    def test_deferred_when_no_model_answers(self):
        with pytest.raises(Deferred):
            self.make(lambda r: httpx.Response(500)).extract("x")
        with pytest.raises(Deferred):
            Extractor(openrouter_key="", gemini_key="").extract("x")

    def test_invalid_json_gets_one_repair(self):
        replies = iter(["not json at all", '```json\n{"items": []}\n```'])
        r = self.make(lambda req: model_reply(next(replies))).extract("x")
        assert r.payload == {"items": []} and r.repaired

    def test_call_cap(self):
        e = self.make(lambda r: model_reply('{"items": []}'))
        for _ in range(MAX_CALLS_PER_RUN):
            e.extract("x")
        with pytest.raises(BudgetSpent):
            e.extract("x")


class TestChallenges:
    def test_form_widget_is_not_a_challenge_but_cloudflare_is(self):
        from waypoint_pipeline.fetch import is_challenge

        form_page = "<main>" + "Isi formulir verifikasi ijazah di bawah ini. " * 40 + '<div class="g-recaptcha"></div></main>'
        assert not is_challenge(form_page)
        assert is_challenge('<div class="g-recaptcha"></div><p>Please verify.</p>')
        assert is_challenge('<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1?ray=1"></script><p>Just a moment</p>')
        normal = (
            "<main>"
            + "Lowongan magang terbaru untuk mahasiswa. " * 40
            + '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></main>'
        )
        assert not is_challenge(normal)

    def test_listing_links_come_before_menu_links(self):
        html = """<div><a href="/info-loker/">Lowongan Kerja Terbaru</a><a href="/verifikasi-ijazah/">Verifikasi Ijazah Alumni</a>
        <a href="/lowongankerja/internship-a/">[Internship] Hotel A Jakarta</a><a href="/lowongankerja/internship-b/">[Internship] Studio B Jakarta</a></div>"""
        links = detail_links(html, "https://example.ac.id/", frozenset({"example.ac.id"}))
        assert links[:2] == ["https://example.ac.id/lowongankerja/internship-a/", "https://example.ac.id/lowongankerja/internship-b/"]
        assert "https://example.ac.id/verifikasi-ijazah/" not in links
