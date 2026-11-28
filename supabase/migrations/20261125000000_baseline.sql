-- Baseline: schema app as applied on the Supabase project on 25 Nov 2026 (W3 schema work).
-- Rebuilt from the live catalog on 28 Nov 2026 so the repo matches production; it is already applied there.
-- RLS is on with no policies on purpose: only the API and pipeline (table owner) read app (AGENTS.md § 12.8).

create schema if not exists app;
create extension if not exists pgcrypto with schema extensions;

create type app.category as enum ('internship', 'seminar', 'call_for_papers', 'competition');
create type app.distance_origin as enum ('home', 'campus');
create type app.extraction_status as enum ('valid', 'needs_review', 'rejected');
create type app.fallback_mode as enum ('online_first', 'nearest_first', 'radius_only');
create type app.feedback_kind as enum ('not_relevant', 'undo_not_relevant');
create type app.found_timing as enum ('early', 'late');
create type app.opportunity_mode as enum ('online', 'onsite', 'hybrid');
create type app.opportunity_status as enum ('needs_review', 'published', 'expired', 'rejected', 'withdrawn');
create type app.opportunity_tag_role as enum ('topic', 'required_skill');
create type app.outcome as enum ('applied', 'missed', 'skipped');
create type app.reminder_channel as enum ('email', 'in_app');
create type app.reminder_status as enum ('scheduled', 'sent', 'failed', 'skipped', 'cancelled');
create type app.source_kind as enum ('official', 'aggregator', 'campus');
create type app.source_status as enum ('ok', 'degraded', 'blocked', 'disabled');
create type app.submission_status as enum ('pending', 'approved', 'rejected');
create type app.tag_kind as enum ('interest', 'skill');
create type app.theme as enum ('dark', 'light');
create type app.trust_level as enum ('official', 'corroborated', 'reviewed');

CREATE OR REPLACE FUNCTION app.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$function$;

create table app.admins (
  profile_id uuid not null,
  granted_by uuid,
  granted_at timestamp with time zone not null default now(),
  constraint admins_pkey PRIMARY KEY (profile_id)
);
create table app.audit_log (
  id uuid not null default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text not null,
  at timestamp with time zone not null default now(),
  details jsonb not null default '{}'::jsonb,
  constraint audit_log_pkey PRIMARY KEY (id),
  constraint audit_log_action_check CHECK ((action = ANY (ARRAY['opportunity_approved'::text, 'opportunity_rejected'::text, 'opportunity_withdrawn'::text, 'submission_approved'::text, 'submission_rejected'::text, 'source_updated'::text, 'admin_granted'::text, 'account_deleted'::text, 'auth_delete_pending'::text, 'auth_delete_done'::text])))
);
create table app.campuses (
  id smallint not null,
  name text not null,
  district_code text not null,
  lat numeric(9,6) not null,
  lng numeric(9,6) not null,
  constraint campuses_pkey PRIMARY KEY (id),
  constraint campuses_lat_check CHECK (((lat >= ('-90'::integer)::numeric) AND (lat <= (90)::numeric))),
  constraint campuses_lng_check CHECK (((lng >= ('-180'::integer)::numeric) AND (lng <= (180)::numeric)))
);
create table app.districts (
  code text not null,
  name text not null,
  city_name text not null,
  province_name text not null,
  lat numeric(9,6) not null,
  lng numeric(9,6) not null,
  constraint districts_pkey PRIMARY KEY (code),
  constraint districts_lat_check CHECK (((lat >= ('-90'::integer)::numeric) AND (lat <= (90)::numeric))),
  constraint districts_lng_check CHECK (((lng >= ('-180'::integer)::numeric) AND (lng <= (180)::numeric)))
);
create table app.extractions (
  id uuid not null default gen_random_uuid(),
  raw_page_id uuid not null,
  model text not null,
  prompt_version text not null,
  payload jsonb not null,
  status app.extraction_status not null,
  errors jsonb not null default '[]'::jsonb,
  opportunity_id uuid,
  created_at timestamp with time zone not null default now(),
  constraint extractions_pkey PRIMARY KEY (id),
  constraint extractions_errors_check CHECK ((jsonb_typeof(errors) = 'array'::text)),
  constraint extractions_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text))
);
create table app.feedback_events (
  id uuid not null default gen_random_uuid(),
  profile_id uuid not null,
  opportunity_id uuid not null,
  kind app.feedback_kind not null,
  tag_id smallint,
  created_at timestamp with time zone not null default now(),
  constraint feedback_events_pkey PRIMARY KEY (id)
);
create table app.hidden_items (
  profile_id uuid not null,
  opportunity_id uuid not null,
  created_at timestamp with time zone not null default now(),
  constraint hidden_items_pkey PRIMARY KEY (profile_id, opportunity_id)
);
create table app.impressions (
  profile_id uuid not null,
  opportunity_id uuid not null,
  first_seen_at timestamp with time zone not null default now(),
  days_left_at_first_seen smallint not null,
  constraint impressions_pkey PRIMARY KEY (profile_id, opportunity_id)
);
create table app.majors (
  id smallint not null,
  slug text not null,
  name text not null,
  constraint majors_slug_key UNIQUE (slug),
  constraint majors_pkey PRIMARY KEY (id)
);
create table app.opportunities (
  id uuid not null default gen_random_uuid(),
  title text not null,
  category app.category not null,
  organizer text not null,
  mode app.opportunity_mode not null,
  district_code text,
  lat numeric(9,6),
  lng numeric(9,6),
  venue_text text,
  starts_at timestamp with time zone,
  ends_at timestamp with time zone,
  registration_deadline timestamp with time zone not null,
  summary text not null,
  requirements text,
  eligible_major_ids smallint[],
  min_semester smallint not null default 1,
  trust_level app.trust_level not null,
  status app.opportunity_status not null,
  primary_source_url text not null,
  last_verified_at timestamp with time zone not null,
  dedupe_key text not null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint opportunities_pkey PRIMARY KEY (id),
  constraint opportunities_check CHECK (((lat IS NULL) = (lng IS NULL))),
  constraint opportunities_check1 CHECK (((mode <> 'online'::app.opportunity_mode) OR ((district_code IS NULL) AND (lat IS NULL) AND (lng IS NULL)))),
  constraint opportunities_check2 CHECK (((ends_at IS NULL) OR (starts_at IS NULL) OR (ends_at >= starts_at))),
  constraint opportunities_lat_check CHECK (((lat >= ('-90'::integer)::numeric) AND (lat <= (90)::numeric))),
  constraint opportunities_lng_check CHECK (((lng >= ('-180'::integer)::numeric) AND (lng <= (180)::numeric))),
  constraint opportunities_min_semester_check CHECK (((min_semester >= 1) AND (min_semester <= 14))),
  constraint opportunities_primary_source_url_check CHECK ((primary_source_url ~* '^https?://'::text)),
  constraint opportunities_requirements_check CHECK (((requirements IS NULL) OR (char_length(requirements) <= 600))),
  constraint opportunities_summary_check CHECK ((char_length(summary) <= 400)),
  constraint opportunities_title_check CHECK (((char_length(title) >= 3) AND (char_length(title) <= 160)))
);
create table app.opportunity_sources (
  id uuid not null default gen_random_uuid(),
  opportunity_id uuid not null,
  extraction_id uuid,
  source_id smallint not null,
  url text not null,
  title_seen text not null,
  deadline_seen date not null,
  seen_at timestamp with time zone not null default now(),
  constraint opportunity_sources_opportunity_id_source_id_url_deadline_s_key UNIQUE (opportunity_id, source_id, url, deadline_seen),
  constraint opportunity_sources_pkey PRIMARY KEY (id),
  constraint opportunity_sources_url_check CHECK ((url ~* '^https?://'::text))
);
create table app.opportunity_tags (
  opportunity_id uuid not null,
  tag_id smallint not null,
  role app.opportunity_tag_role not null,
  constraint opportunity_tags_pkey PRIMARY KEY (opportunity_id, tag_id, role)
);
create table app.pipeline_runs (
  id uuid not null default gen_random_uuid(),
  job text not null,
  started_at timestamp with time zone not null,
  finished_at timestamp with time zone,
  status text not null,
  summary jsonb not null,
  constraint pipeline_runs_pkey PRIMARY KEY (id),
  constraint pipeline_runs_job_check CHECK ((job = ANY (ARRAY['pipeline_daily'::text, 'expire'::text, 'reminders'::text, 'auth_delete_retry'::text]))),
  constraint pipeline_runs_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'partial'::text, 'failed'::text])))
);
create table app.profile_tags (
  profile_id uuid not null,
  tag_id smallint not null,
  constraint profile_tags_pkey PRIMARY KEY (profile_id, tag_id)
);
create table app.profiles (
  id uuid not null,
  display_name text not null,
  semester smallint not null,
  major_id smallint not null,
  campus_id smallint,
  home_district_code text,
  distance_origin app.distance_origin not null default 'home'::app.distance_origin,
  radius_km smallint not null default 25,
  fallback_mode app.fallback_mode not null default 'online_first'::app.fallback_mode,
  looking_for app.category[] not null default ARRAY['internship'::app.category, 'seminar'::app.category, 'call_for_papers'::app.category, 'competition'::app.category],
  email_reminders boolean not null default true,
  in_app_reminders boolean not null default true,
  daily_digest boolean not null default true,
  theme app.theme not null default 'dark'::app.theme,
  consent_version text,
  consented_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint profiles_pkey PRIMARY KEY (id),
  constraint profiles_check CHECK (((distance_origin <> 'home'::app.distance_origin) OR (home_district_code IS NOT NULL))),
  constraint profiles_check1 CHECK (((distance_origin <> 'campus'::app.distance_origin) OR (campus_id IS NOT NULL))),
  constraint profiles_display_name_check CHECK (((char_length(display_name) >= 1) AND (char_length(display_name) <= 60))),
  constraint profiles_looking_for_check CHECK ((cardinality(looking_for) > 0)),
  constraint profiles_radius_km_check CHECK (((radius_km >= 1) AND (radius_km <= 100))),
  constraint profiles_semester_check CHECK (((semester >= 1) AND (semester <= 14)))
);
create table app.raw_pages (
  id uuid not null default gen_random_uuid(),
  source_id smallint not null,
  url text not null,
  fetched_at timestamp with time zone not null default now(),
  http_status smallint not null,
  content_sha256 text not null,
  clean_text text,
  constraint raw_pages_source_id_url_content_sha256_key UNIQUE (source_id, url, content_sha256),
  constraint raw_pages_pkey PRIMARY KEY (id),
  constraint raw_pages_clean_text_check CHECK (((clean_text IS NULL) OR (char_length(clean_text) <= 60000))),
  constraint raw_pages_content_sha256_check CHECK ((content_sha256 ~ '^[0-9a-f]{64}$'::text)),
  constraint raw_pages_http_status_check CHECK (((http_status >= 100) AND (http_status <= 599))),
  constraint raw_pages_url_check CHECK ((url ~* '^https?://'::text))
);
create table app.relevance_ratings (
  profile_id uuid not null,
  opportunity_id uuid not null,
  rank_position smallint not null,
  relevant boolean not null,
  rated_at timestamp with time zone not null default now(),
  constraint relevance_ratings_pkey PRIMARY KEY (profile_id, opportunity_id),
  constraint relevance_ratings_rank_position_check CHECK (((rank_position >= 1) AND (rank_position <= 5)))
);
create table app.reminders (
  id uuid not null default gen_random_uuid(),
  profile_id uuid not null,
  opportunity_id uuid not null,
  offset_days smallint not null,
  due_on date not null,
  channel app.reminder_channel not null,
  status app.reminder_status not null default 'scheduled'::app.reminder_status,
  attempts smallint not null default 0,
  last_error text,
  provider_message_id text,
  sent_at timestamp with time zone,
  opened_at timestamp with time zone,
  constraint reminders_profile_id_opportunity_id_offset_days_channel_key UNIQUE (profile_id, opportunity_id, offset_days, channel),
  constraint reminders_pkey PRIMARY KEY (id),
  constraint reminders_attempts_check CHECK (((attempts >= 0) AND (attempts <= 3))),
  constraint reminders_offset_days_check CHECK ((offset_days = ANY (ARRAY[7, 3, 1])))
);
create table app.saved_items (
  profile_id uuid not null,
  opportunity_id uuid not null,
  saved_at timestamp with time zone not null default now(),
  muted boolean not null default false,
  found_timing app.found_timing,
  outcome app.outcome,
  constraint saved_items_pkey PRIMARY KEY (profile_id, opportunity_id)
);
create table app.sources (
  id smallint not null,
  name text not null,
  base_url text not null,
  allowed_hosts text[] not null,
  list_urls text[] not null,
  kind app.source_kind not null,
  status app.source_status not null default 'ok'::app.source_status,
  robots_checked_at timestamp with time zone,
  terms_note text not null,
  consecutive_failures smallint not null default 0,
  last_success_at timestamp with time zone,
  constraint sources_pkey PRIMARY KEY (id),
  constraint sources_allowed_hosts_check CHECK ((cardinality(allowed_hosts) > 0)),
  constraint sources_base_url_check CHECK ((base_url ~* '^https://'::text)),
  constraint sources_consecutive_failures_check CHECK ((consecutive_failures >= 0)),
  constraint sources_list_urls_check CHECK ((cardinality(list_urls) > 0))
);
create table app.submissions (
  id uuid not null default gen_random_uuid(),
  submitted_by uuid,
  contact_email text,
  payload jsonb not null,
  status app.submission_status not null default 'pending'::app.submission_status,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  review_reason text,
  opportunity_id uuid,
  created_at timestamp with time zone not null default now(),
  constraint submissions_pkey PRIMARY KEY (id),
  constraint submissions_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text))
);
create table app.tags (
  id smallint not null,
  slug text not null,
  label text not null,
  kind app.tag_kind not null,
  constraint tags_slug_key UNIQUE (slug),
  constraint tags_pkey PRIMARY KEY (id)
);

alter table app.admins add constraint admins_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES app.profiles(id) ON DELETE SET NULL;
alter table app.admins add constraint admins_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.campuses add constraint campuses_district_code_fkey FOREIGN KEY (district_code) REFERENCES app.districts(code);
alter table app.extractions add constraint extractions_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE SET NULL;
alter table app.extractions add constraint extractions_raw_page_id_fkey FOREIGN KEY (raw_page_id) REFERENCES app.raw_pages(id);
alter table app.feedback_events add constraint feedback_events_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.feedback_events add constraint feedback_events_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.feedback_events add constraint feedback_events_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES app.tags(id) ON DELETE SET NULL;
alter table app.hidden_items add constraint hidden_items_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.hidden_items add constraint hidden_items_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.impressions add constraint impressions_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.impressions add constraint impressions_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.opportunities add constraint opportunities_district_code_fkey FOREIGN KEY (district_code) REFERENCES app.districts(code);
alter table app.opportunity_sources add constraint opportunity_sources_extraction_id_fkey FOREIGN KEY (extraction_id) REFERENCES app.extractions(id) ON DELETE SET NULL;
alter table app.opportunity_sources add constraint opportunity_sources_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.opportunity_sources add constraint opportunity_sources_source_id_fkey FOREIGN KEY (source_id) REFERENCES app.sources(id);
alter table app.opportunity_tags add constraint opportunity_tags_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.opportunity_tags add constraint opportunity_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES app.tags(id);
alter table app.profile_tags add constraint profile_tags_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.profile_tags add constraint profile_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES app.tags(id);
alter table app.profiles add constraint profiles_campus_id_fkey FOREIGN KEY (campus_id) REFERENCES app.campuses(id);
alter table app.profiles add constraint profiles_home_district_code_fkey FOREIGN KEY (home_district_code) REFERENCES app.districts(code);
alter table app.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table app.profiles add constraint profiles_major_id_fkey FOREIGN KEY (major_id) REFERENCES app.majors(id);
alter table app.raw_pages add constraint raw_pages_source_id_fkey FOREIGN KEY (source_id) REFERENCES app.sources(id);
alter table app.relevance_ratings add constraint relevance_ratings_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.relevance_ratings add constraint relevance_ratings_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.reminders add constraint reminders_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.reminders add constraint reminders_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.saved_items add constraint saved_items_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE CASCADE;
alter table app.saved_items add constraint saved_items_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES app.profiles(id) ON DELETE CASCADE;
alter table app.submissions add constraint submissions_opportunity_id_fkey FOREIGN KEY (opportunity_id) REFERENCES app.opportunities(id) ON DELETE SET NULL;
alter table app.submissions add constraint submissions_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES app.profiles(id) ON DELETE SET NULL;
alter table app.submissions add constraint submissions_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES app.profiles(id) ON DELETE SET NULL;

CREATE INDEX extractions_opportunity_id_idx ON app.extractions USING btree (opportunity_id);
CREATE INDEX extractions_raw_page_id_idx ON app.extractions USING btree (raw_page_id);
CREATE INDEX feedback_events_opportunity_id_idx ON app.feedback_events USING btree (opportunity_id);
CREATE INDEX feedback_events_profile_tag_idx ON app.feedback_events USING btree (profile_id, tag_id);
CREATE INDEX hidden_items_opportunity_id_idx ON app.hidden_items USING btree (opportunity_id);
CREATE INDEX opportunities_category_idx ON app.opportunities USING btree (category);
CREATE INDEX opportunities_published_deadline_idx ON app.opportunities USING btree (registration_deadline) WHERE (status = 'published'::app.opportunity_status);
CREATE INDEX opportunities_status_deadline_idx ON app.opportunities USING btree (status, registration_deadline);
CREATE INDEX opportunity_sources_agreement_idx ON app.opportunity_sources USING btree (opportunity_id, source_id, deadline_seen);
CREATE INDEX opportunity_tags_tag_id_idx ON app.opportunity_tags USING btree (tag_id);
CREATE INDEX profile_tags_tag_id_idx ON app.profile_tags USING btree (tag_id);
CREATE INDEX reminders_due_scheduled_idx ON app.reminders USING btree (due_on) WHERE (status = 'scheduled'::app.reminder_status);
CREATE INDEX reminders_opportunity_id_idx ON app.reminders USING btree (opportunity_id);
CREATE INDEX reminders_profile_due_idx ON app.reminders USING btree (profile_id, due_on);
CREATE INDEX saved_items_opportunity_id_idx ON app.saved_items USING btree (opportunity_id);
CREATE INDEX submissions_pending_idx ON app.submissions USING btree (created_at) WHERE (status = 'pending'::app.submission_status);
CREATE INDEX submissions_submitted_by_created_idx ON app.submissions USING btree (submitted_by, created_at);
CREATE UNIQUE INDEX opportunities_dedupe_key_active_idx ON app.opportunities USING btree (dedupe_key) WHERE (status <> 'rejected'::app.opportunity_status);

CREATE TRIGGER opportunities_set_updated_at BEFORE UPDATE ON app.opportunities FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON app.profiles FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

alter table app.admins enable row level security;
alter table app.audit_log enable row level security;
alter table app.campuses enable row level security;
alter table app.districts enable row level security;
alter table app.extractions enable row level security;
alter table app.feedback_events enable row level security;
alter table app.hidden_items enable row level security;
alter table app.impressions enable row level security;
alter table app.majors enable row level security;
alter table app.opportunities enable row level security;
alter table app.opportunity_sources enable row level security;
alter table app.opportunity_tags enable row level security;
alter table app.pipeline_runs enable row level security;
alter table app.profile_tags enable row level security;
alter table app.profiles enable row level security;
alter table app.raw_pages enable row level security;
alter table app.relevance_ratings enable row level security;
alter table app.reminders enable row level security;
alter table app.saved_items enable row level security;
alter table app.sources enable row level security;
alter table app.submissions enable row level security;
alter table app.tags enable row level security;

revoke all on schema app from anon, authenticated;
revoke all on all tables in schema app from anon, authenticated;
