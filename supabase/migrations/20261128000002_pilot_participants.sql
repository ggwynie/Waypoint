-- Data.md § 7 app.pilot_participants: who joined the two-week pilot (8–21 Dec) and accepted its consent.
-- Survey contact details never enter the database. Rows go with the profile when an account is deleted.
create table if not exists app.pilot_participants (
  profile_id uuid not null,
  pilot_consent_version text not null,
  joined_at timestamp with time zone not null default now(),
  keep_account boolean not null default false,
  constraint pilot_participants_pkey primary key (profile_id),
  constraint pilot_participants_profile_id_fkey foreign key (profile_id) references app.profiles(id) on delete cascade,
  constraint pilot_participants_consent_check check (char_length(pilot_consent_version) between 1 and 40)
);

alter table app.pilot_participants enable row level security;
revoke all on app.pilot_participants from anon, authenticated;
