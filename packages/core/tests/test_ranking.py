from datetime import UTC, datetime, timedelta

import pytest
from waypoint_core.enums import Category, DistanceOrigin, FallbackMode, OpportunityMode, TrustLevel
from waypoint_core.ranking import (
    Listing,
    Point,
    Student,
    distance_part,
    haversine_km,
    learned_weight,
    prep_part,
    rank_feed,
    rank_one,
    round_half_up,
)
from waypoint_core.timeutil import days_left, end_of_day_wib

NOW = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)  # 10:00 WIB
HOME = Point(-6.2, 106.8)


def student(**kw: object) -> Student:
    base: dict[str, object] = dict(
        major_id=1,
        major_name="Computer Science",
        semester=5,
        origin_kind=DistanceOrigin.home,
        home=HOME,
        campus=None,
        radius_km=25,
        fallback_mode=FallbackMode.online_first,
        looking_for=frozenset(Category),
        interests=frozenset({"software", "data"}),
        skills=frozenset({"python"}),
        weights={},
    )
    base.update(kw)
    return Student(**base)  # type: ignore[arg-type]


def listing(id: str = "x", km_north: float = 0.0, **kw: object) -> Listing:
    base: dict[str, object] = dict(
        id=id,
        category=Category.internship,
        mode=OpportunityMode.onsite,
        location=Point(HOME.lat + km_north / 110.574, HOME.lng),
        eligible_major_ids=None,
        eligible_major_names=(),
        min_semester=1,
        topic_tags=("software",),
        required_skill_tags=("python",),
        registration_deadline=end_of_day_wib(NOW.date() + timedelta(days=14)),
        trust_level=TrustLevel.official,
    )
    base.update(kw)
    return Listing(**base)  # type: ignore[arg-type]


class TestParts:
    @pytest.mark.parametrize(("d", "expected"), [(0, 1.0), (12.5, 0.75), (25, 0.5), (50, 0.125), (100, 0.0625)])
    def test_distance_inside_and_outside(self, d: float, expected: float) -> None:
        assert distance_part(d, 25, False) == pytest.approx(expected)

    def test_distance_online_and_unknown(self) -> None:
        assert distance_part(80, 25, True) == 1.0
        assert distance_part(None, 25, False) == 0.5

    @pytest.mark.parametrize(("n", "expected"), [(0, 0.2), (2, 0.2), (3, 0.6), (6, 0.6), (7, 1.0), (30, 1.0), (31, 0.7), (200, 0.7)])
    def test_prep_time_boundaries(self, n: int, expected: float) -> None:
        assert prep_part(n) == expected

    def test_learned_weight(self) -> None:
        assert learned_weight([]) == 1.0
        assert learned_weight([0]) == pytest.approx(0.8)
        assert learned_weight([0, 0]) == pytest.approx(0.64)
        assert learned_weight([14]) == pytest.approx(0.9)
        assert learned_weight([0] * 6) == 0.5

    def test_round_half_up_not_bankers(self) -> None:
        assert round_half_up(84.5) == 85
        assert round_half_up(85.5) == 86

    def test_haversine_scale(self) -> None:
        # 0.1 degree of latitude is about 11.1 km.
        assert haversine_km(Point(-6.2, 106.8), Point(-6.1, 106.8)) == pytest.approx(11.12, abs=0.05)


class TestRankOne:
    def test_full_example_sums_to_fit(self) -> None:
        r = rank_one(student(), listing(km_north=12.5), NOW, {"software": "Software", "python": "Python"})
        # major 0.6, match 1.0, distance 0.75, prep 1.0, trust 1.0 → 18 + 30 + 15 + 10 + 10
        assert r.fit == 83
        assert [p.key for p in r.fit_parts] == ["major", "match", "distance", "prep_time", "trust"]
        assert abs(sum(p.points for p in r.fit_parts) - r.fit) <= 1
        assert r.distance_km == 13
        assert r.in_radius and r.eligible and r.group == "A"
        assert r.why == "Open to all majors, matches Software and Python, 13 km from home"

    def test_major_listed_and_not_listed(self) -> None:
        yes = rank_one(
            student(), listing(eligible_major_ids=(1, 2), eligible_major_names=("Computer Science", "Information Systems")), NOW, {}
        )
        no = rank_one(
            student(major_id=3, major_name="Management"),
            listing(eligible_major_ids=(1, 2), eligible_major_names=("Computer Science", "Information Systems")),
            NOW,
            {},
        )
        assert yes.fit_parts[0].points == 30
        assert no.fit_parts[0].points == 0
        assert no.block_reason == "Open to Computer Science and Information Systems only."
        assert no.group == "C"
        assert no.why.startswith("Not open to Management")

    def test_semester_block_reason(self) -> None:
        r = rank_one(student(semester=4), listing(min_semester=5), NOW, {})
        assert r.block_reason == "For semester 5 and up. You are in semester 4."
        assert not r.eligible

    def test_learned_weight_lowers_match_only(self) -> None:
        plain = rank_one(student(), listing(required_skill_tags=()), NOW, {})
        tuned = rank_one(student(weights={"software": 0.64}), listing(required_skill_tags=()), NOW, {})
        assert plain.fit_parts[1].points == 30
        assert tuned.fit_parts[1].points == pytest.approx(19.2)
        assert [p.points for i, p in enumerate(tuned.fit_parts) if i != 1] == [p.points for i, p in enumerate(plain.fit_parts) if i != 1]

    def test_no_tags_gives_half_match(self) -> None:
        r = rank_one(student(), listing(topic_tags=(), required_skill_tags=()), NOW, {})
        assert r.fit_parts[1].points == 15

    def test_online_and_hybrid(self) -> None:
        online = rank_one(student(), listing(mode=OpportunityMode.online, location=None), NOW, {})
        hybrid = rank_one(student(), listing(mode=OpportunityMode.hybrid, km_north=60), NOW, {})
        assert online.distance_km is None and online.fit_parts[2].points == 20 and online.in_radius
        assert hybrid.distance_km == 60 and hybrid.fit_parts[2].points == 20 and hybrid.in_radius

    def test_outside_radius_reason(self) -> None:
        r = rank_one(student(), listing(km_north=50), NOW, {})
        assert not r.in_radius and r.group == "B"
        assert "50 km from home, outside your radius" in r.why

    def test_origin_falls_back_to_the_other_point(self) -> None:
        r = rank_one(student(origin_kind=DistanceOrigin.campus, campus=None), listing(km_north=10), NOW, {})
        assert r.distance_km == 10 and "from home" in r.why

    def test_no_origin_at_all(self) -> None:
        r = rank_one(student(home=None, campus=None), listing(km_north=10), NOW, {})
        assert r.distance_km is None and r.fit_parts[2].points == 10

    def test_closes_soon_in_why(self) -> None:
        r = rank_one(student(), listing(registration_deadline=end_of_day_wib(NOW.date() + timedelta(days=2))), NOW, {})
        assert r.why.endswith("closes in 2 days") and r.days_left == 2

    def test_days_left_uses_wib(self) -> None:
        late_evening_utc = datetime(2026, 12, 1, 17, 30, tzinfo=UTC)  # already 2 Dec in WIB
        assert days_left(end_of_day_wib(NOW.date() + timedelta(days=1)), late_evening_utc) == 0


class TestOrder:
    def test_groups_and_ties(self) -> None:
        items = [
            listing("far", km_north=40),
            listing("near", km_north=2),
            listing("blocked", min_semester=7),
            listing("online", mode=OpportunityMode.online, location=None),
        ]
        order = [r.listing.id for r in rank_feed(student(), items, NOW)]
        assert order[-1] == "blocked"
        assert order.index("far") > order.index("near")
        assert order.index("far") > order.index("online")

    def test_nearest_first_orders_group_b_by_distance(self) -> None:
        items = [listing("b80", km_north=80, trust_level=TrustLevel.official), listing("b30", km_north=30, trust_level=TrustLevel.reviewed)]
        order = [r.listing.id for r in rank_feed(student(fallback_mode=FallbackMode.nearest_first), items, NOW)]
        assert order == ["b30", "b80"]

    def test_radius_only_drops_everything_beyond(self) -> None:
        items = [listing("in", km_north=5), listing("out", km_north=40), listing("out_blocked", km_north=40, min_semester=9)]
        order = [r.listing.id for r in rank_feed(student(fallback_mode=FallbackMode.radius_only), items, NOW)]
        assert order == ["in"]

    def test_category_filter(self) -> None:
        items = [listing("i"), listing("s", category=Category.seminar)]
        order = [r.listing.id for r in rank_feed(student(looking_for=frozenset({Category.seminar})), items, NOW)]
        assert order == ["s"]

    def test_tie_breaks_on_earlier_deadline_then_id(self) -> None:
        d1 = end_of_day_wib(NOW.date() + timedelta(days=10))
        d2 = end_of_day_wib(NOW.date() + timedelta(days=20))
        items = [listing("z", registration_deadline=d2), listing("b", registration_deadline=d1), listing("a", registration_deadline=d1)]
        assert [r.listing.id for r in rank_feed(student(), items, NOW)] == ["a", "b", "z"]
