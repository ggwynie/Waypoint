"""Request and response shapes from AGENTS.md § 9. Inputs forbid unknown keys and carry explicit bounds (§ 12.7)."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from waypoint_core.enums import (
    Category,
    DistanceOrigin,
    FallbackMode,
    FeedbackKind,
    FoundTiming,
    OpportunityMode,
    Outcome,
    ReminderChannel,
    ReminderStatus,
    SourceKind,
    SourceStatus,
    SubmissionStatus,
    Theme,
    TrustLevel,
)

Text = Annotated[str, StringConstraints(strip_whitespace=True)]


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FitPartOut(BaseModel):
    key: Literal["major", "match", "distance", "prep_time", "trust"]
    points: float
    max: int
    explain: str


class FeedItem(BaseModel):
    id: str
    title: str
    category: Category
    organizer: str
    mode: OpportunityMode
    venue_text: str | None
    requirements: str | None
    fee: str | None
    registration_deadline: str
    days_left: int
    distance_km: int | None
    in_radius: bool
    eligible: bool
    block_reason: str | None
    fit: int
    fit_parts: list[FitPartOut]
    why: str
    trust_level: TrustLevel
    primary_source_url: str
    source_host: str
    last_verified_at: str
    topic_tags: list[str]
    required_skill_tags: list[str]
    min_semester: int | None
    is_saved: bool
    lat: float | None
    lng: float | None


class LatLng(BaseModel):
    lat: float
    lng: float


class Learned(BaseModel):
    tag: str
    weight: float
    last_clicked_at: str


class Pilot(BaseModel):
    pilot_consent_version: str
    joined_at: str
    keep_account: bool


class Me(BaseModel):
    display_name: str
    email: str
    semester: int
    major_id: int
    campus_id: int | None
    home_district_code: str | None
    distance_origin: DistanceOrigin
    radius_km: int
    fallback_mode: FallbackMode
    looking_for: list[Category]
    email_reminders: bool
    in_app_reminders: bool
    theme: Theme
    consent_version: str | None
    tags: list[str]
    learned: list[Learned]
    origin: LatLng | None
    campus: LatLng | None
    is_admin: bool
    pilot: Pilot | None = None


class PilotJoin(In):
    pilot_consent_version: Annotated[Text, Field(min_length=1, max_length=40, pattern=r"^pilot-[0-9]{4}-[0-9]{2}-v[0-9]+$")]


class PilotPatch(In):
    keep_account: bool


class MePatch(In):
    display_name: Annotated[Text, Field(min_length=1, max_length=60)] | None = None
    semester: Annotated[int, Field(ge=1, le=14)] | None = None
    major_id: Annotated[int, Field(ge=1, le=32767)] | None = None
    campus_id: Annotated[int, Field(ge=1, le=32767)] | None = None
    home_district_code: Annotated[Text, Field(min_length=1, max_length=20)] | None = None
    distance_origin: DistanceOrigin | None = None
    radius_km: Annotated[int, Field(ge=1, le=100)] | None = None
    fallback_mode: FallbackMode | None = None
    looking_for: Annotated[list[Category], Field(min_length=1, max_length=4)] | None = None
    email_reminders: bool | None = None
    in_app_reminders: bool | None = None
    theme: Theme | None = None
    consent_version: Annotated[Text, Field(min_length=1, max_length=40)] | None = None
    tags: Annotated[list[Annotated[Text, Field(max_length=40)]], Field(max_length=40)] | None = None


class MePut(MePatch):
    semester: Annotated[int, Field(ge=1, le=14)]
    major_id: Annotated[int, Field(ge=1, le=32767)]
    consent_version: Annotated[Text, Field(min_length=1, max_length=40)]


class DeleteMe(In):
    confirm_email: Annotated[Text, Field(min_length=3, max_length=320)]


class SavedOut(BaseModel):
    opportunity: FeedItem
    saved_at: str
    muted: bool
    found_timing: FoundTiming | None
    outcome: Outcome | None


class SavedPatch(In):
    muted: bool | None = None
    found_timing: FoundTiming | None = None
    outcome: Outcome | None = None


class ReminderOut(BaseModel):
    id: str
    opportunity_id: str
    offset_days: Literal[7, 3, 1]
    due_on: str
    channel: ReminderChannel
    status: ReminderStatus


class FeedbackIn(In):
    opportunity_id: Annotated[Text, Field(min_length=1, max_length=64)]
    kind: FeedbackKind


class ImpressionIn(In):
    opportunity_id: Annotated[Text, Field(min_length=1, max_length=64)]


class RatingIn(In):
    opportunity_id: Annotated[Text, Field(min_length=1, max_length=64)]
    rank_position: Annotated[int, Field(ge=1, le=5)]
    relevant: bool


class SubmissionIn(In):
    title: Annotated[Text, Field(min_length=3, max_length=160)]
    category: Category
    organizer: Annotated[Text, Field(min_length=2, max_length=160)]
    source_url: Annotated[Text, Field(min_length=8, max_length=500, pattern=r"^https?://")]
    registration_deadline: date
    mode: OpportunityMode
    district_code: Annotated[Text, Field(max_length=20)] | None = None
    requirements: Annotated[Text, Field(max_length=600)] | None = None
    fee: Annotated[Text, Field(max_length=100)] | None = None
    summary: Annotated[Text, Field(max_length=400)] | None = None


class SubmissionOut(BaseModel):
    id: str
    title: str
    category: Category
    registration_deadline: str
    status: SubmissionStatus
    review_reason: str | None
    created_at: str


class DuplicateOf(BaseModel):
    id: str
    title: str
    registration_deadline: str


class QueueItem(BaseModel):
    id: str
    kind: Literal["opportunity", "submission"]
    title: str
    category: Category
    organizer: str
    mode: OpportunityMode
    venue_text: str | None
    registration_deadline: str
    days_left: int
    eligible_majors: list[str] | None
    min_semester: int | None
    requirements: str | None
    fee: str | None
    trust_level: TrustLevel
    source_name: str
    source_host: str
    source_excerpt: str
    evidence: list[str]
    reasons: list[Literal["single_source", "requirements_missing", "l2_failed", "possible_duplicate", "student_submission"]]
    duplicate_of: DuplicateOf | None


class ApproveIn(In):
    requirements: Annotated[Text, Field(max_length=600)] | None = None
    fee: Annotated[Text, Field(max_length=100)] | None = None


class RejectIn(In):
    reason: Annotated[Text, Field(min_length=3, max_length=300)]


class LastRun(BaseModel):
    pages: int
    new: int
    published: int
    needs_review: int


class SourceRow(BaseModel):
    id: int
    name: str
    kind: SourceKind
    status: SourceStatus
    last_success_at: str | None
    consecutive_failures: int
    last_run: LastRun | None


class SourcePatch(In):
    status: Literal["ok", "disabled"]
