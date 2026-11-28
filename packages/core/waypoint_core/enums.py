"""Enum values exactly as AGENTS.md § 6.1 and the app schema define them."""

from enum import StrEnum


class Category(StrEnum):
    internship = "internship"
    seminar = "seminar"
    call_for_papers = "call_for_papers"
    competition = "competition"


class OpportunityMode(StrEnum):
    online = "online"
    onsite = "onsite"
    hybrid = "hybrid"


class TrustLevel(StrEnum):
    official = "official"
    corroborated = "corroborated"
    reviewed = "reviewed"


class OpportunityStatus(StrEnum):
    needs_review = "needs_review"
    published = "published"
    expired = "expired"
    rejected = "rejected"
    withdrawn = "withdrawn"


class DistanceOrigin(StrEnum):
    home = "home"
    campus = "campus"


class FallbackMode(StrEnum):
    online_first = "online_first"
    nearest_first = "nearest_first"
    radius_only = "radius_only"


class Theme(StrEnum):
    dark = "dark"
    light = "light"


class TagKind(StrEnum):
    interest = "interest"
    skill = "skill"


class OpportunityTagRole(StrEnum):
    topic = "topic"
    required_skill = "required_skill"


class SourceKind(StrEnum):
    official = "official"
    aggregator = "aggregator"
    campus = "campus"


class SourceStatus(StrEnum):
    ok = "ok"
    degraded = "degraded"
    blocked = "blocked"
    disabled = "disabled"


class ExtractionStatus(StrEnum):
    valid = "valid"
    needs_review = "needs_review"
    rejected = "rejected"


class SubmissionStatus(StrEnum):
    pending = "pending"
    approved = "approved"
    rejected = "rejected"


class FoundTiming(StrEnum):
    early = "early"
    late = "late"


class Outcome(StrEnum):
    applied = "applied"
    missed = "missed"
    skipped = "skipped"


class ReminderChannel(StrEnum):
    email = "email"
    in_app = "in_app"


class ReminderStatus(StrEnum):
    scheduled = "scheduled"
    sent = "sent"
    failed = "failed"
    skipped = "skipped"
    cancelled = "cancelled"


class FeedbackKind(StrEnum):
    not_relevant = "not_relevant"
    undo_not_relevant = "undo_not_relevant"


TRUST_VALUE: dict[TrustLevel, float] = {TrustLevel.official: 1.0, TrustLevel.corroborated: 0.8, TrustLevel.reviewed: 0.6}
