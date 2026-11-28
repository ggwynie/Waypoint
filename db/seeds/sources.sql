-- The six public sources named in the proposal (§ 4.5), checked by the team on 21 Nov 2026.
-- robots.txt was re-checked for WaypointBot/1.0 on 28 Nov 2026: all six allow the listing page.
insert into app.sources (id, name, base_url, allowed_hosts, list_urls, kind, status, robots_checked_at, terms_note)
values
  (10, 'Kemdiktisaintek announcements', 'https://kemdiktisaintek.go.id/', array['kemdiktisaintek.go.id'],
   array['https://kemdiktisaintek.go.id/announcement'], 'official', 'ok', '2026-11-28T00:00:00Z',
   'Public announcements page. Checked by the team on 21 Nov 2026 (proposal 4.5); robots.txt has no rules (404), re-checked 28 Nov 2026.'),
  (11, 'UBM Alumni & Career Center', 'https://careercenter.ubm.ac.id/', array['careercenter.ubm.ac.id'],
   array['https://careercenter.ubm.ac.id/'], 'campus', 'ok', '2026-11-28T00:00:00Z',
   'Public career listings; internships only (job vacancies are out of scope). Checked 21 Nov 2026; robots.txt has no rules (404), re-checked 28 Nov 2026.'),
  (12, 'LLDIKTI Wilayah III announcements', 'https://lldikti3.kemdiktisaintek.go.id/', array['lldikti3.kemdiktisaintek.go.id'],
   array['https://lldikti3.kemdiktisaintek.go.id/pengumuman/'], 'official', 'ok', '2026-11-28T00:00:00Z',
   'Public announcements (Jakarta region). Checked 21 Nov 2026; robots.txt allows WaypointBot, re-checked 28 Nov 2026.'),
  (13, 'UPH Events', 'https://www.uph.edu/', array['www.uph.edu'],
   array['https://www.uph.edu/events/'], 'official', 'ok', '2026-11-28T00:00:00Z',
   'Public events page (seminars). Checked 21 Nov 2026; robots.txt allows WaypointBot, re-checked 28 Nov 2026.'),
  (14, 'UBM journals', 'https://journal.ubm.ac.id/', array['journal.ubm.ac.id'],
   array['https://journal.ubm.ac.id/'], 'official', 'ok', '2026-11-28T00:00:00Z',
   'Campus journals (calls for papers). Checked 21 Nov 2026; robots.txt allows WaypointBot, re-checked 28 Nov 2026.'),
  (15, 'Bank Indonesia Internship', 'https://www.bi.go.id/', array['www.bi.go.id'],
   array['https://www.bi.go.id/id/karier/internship-program.aspx'], 'official', 'ok', '2026-11-28T00:00:00Z',
   'Official internship programme page. Checked 21 Nov 2026; robots.txt allows WaypointBot, re-checked 28 Nov 2026.')
on conflict (id) do update set
  name = excluded.name, base_url = excluded.base_url, allowed_hosts = excluded.allowed_hosts, list_urls = excluded.list_urls,
  kind = excluded.kind, robots_checked_at = excluded.robots_checked_at, terms_note = excluded.terms_note;

-- Earlier trial sources (ids 1-9) are scholarships, job portals or outside the region (non-goals, § 15).
-- They stay for the record but are never crawled again.
update app.sources set status = 'disabled' where id between 1 and 9 and status <> 'blocked';
