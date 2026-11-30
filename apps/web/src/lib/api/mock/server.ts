/* In-browser stand-in for the FastAPI routes, used only while NEXT_PUBLIC_API_URL is empty.
 * It mirrors the Fit rules so the demo re-ranks when the radius changes; the real ranking lives in
 * packages/core ranking.py. */
import type { SavedPatch, WaypointApi } from "../client";
import {
  ApiError,
  type Campus,
  type District,
  type Major,
  type Tag,
  type FeedItem,
  type FeedQuery,
  type FitPart,
  type FoundTiming,
  type Me,
  type MePatch,
  type Outcome,
  type QueueItem,
  type Reminder,
  type SavedItem,
  type SourceRow,
  type Submission,
  type SubmissionInput,
  type SubmissionStatus,
  type TrustLevel,
} from "../types";
import {
  CAMPUSES,
  DEMO_EMAIL,
  DISTRICTS,
  MAJORS,
  OPPORTUNITIES,
  QUEUE,
  SOURCES,
  TAGS,
  fromScenePx,
  type DemoOpportunity,
  type DemoQueueItem,
} from "./fixtures";

export const DEMO_STORE_KEY = "wp-demo-v2";
const SESSION_KEY = "wp-demo-session";
const DAY = 86_400_000;
const SUBMISSIONS_PER_DAY = 5;
const TRUST_VALUE: Record<TrustLevel, number> = { official: 1, corroborated: 0.8, reviewed: 0.6 };
const TRUST_LABEL: Record<TrustLevel, string> = {
  official: "Official source",
  corroborated: "Confirmed by 2 sources",
  reviewed: "Reviewed by admin",
};

type SavedRow = { saved_at: string; muted: boolean; found_timing: FoundTiming | null; outcome: Outcome | null };
type DemoSubmission = Omit<Submission, "status" | "review_reason"> & { queueId: string };
type Store = {
  profile: Omit<Me, "email" | "learned" | "origin" | "campus" | "is_admin" | "pilot"> | null;
  pilot?: Me["pilot"];
  ratings?: Record<string, boolean>;
  saved: Record<string, SavedRow>;
  hidden: string[];
  events: { opportunity_id: string; tag: string; created_at: string }[];
  extra: DemoOpportunity[];
  queue: DemoQueueItem[];
  decisions: Record<string, { status: Exclude<SubmissionStatus, "pending">; reason: string | null }>;
  submissions: DemoSubmission[];
  sourcesOff: number[];
};
/** `shared` marks the try-it demo account, which nobody may delete. */
export type DemoSession = { email: string; name: string; shared?: boolean };

/** Start of today in Asia/Jakarta (UTC+7, no DST), as a UTC timestamp. */
export function todayWib(now = Date.now()): number {
  const wib = now + 7 * 3600_000;
  return wib - (wib % DAY) - 7 * 3600_000;
}

function seed(): Store {
  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  return {
    profile: {
      display_name: "Rani Putri",
      semester: 6,
      major_id: 1,
      campus_id: 93,
      home_district_code: "31.72.05",
      distance_origin: "home",
      radius_km: 25,
      fallback_mode: "online_first",
      looking_for: ["internship", "seminar", "call_for_papers", "competition"],
      email_reminders: true,
      in_app_reminders: true,
      theme: "light",
      consent_version: "2026-11-v1",
      tags: ["software", "data", "cyber_security", "javascript", "sql", "figma"],
    },
    saved: {
      c1: { saved_at: iso(4 * DAY), muted: false, found_timing: null, outcome: null },
      s1: { saved_at: iso(2 * DAY), muted: false, found_timing: "late", outcome: null },
      i1: { saved_at: iso(6 * DAY), muted: false, found_timing: "early", outcome: null },
      p1: { saved_at: iso(1 * DAY), muted: false, found_timing: null, outcome: null },
    },
    hidden: [],
    events: [{ opportunity_id: "seed", tag: "research", created_at: iso(5 * DAY) }],
    extra: [],
    queue: QUEUE,
    decisions: {},
    submissions: [],
    sourcesOff: [],
  };
}

function read<T>(storage: () => Storage, key: string): T | null {
  try {
    const raw = storage().getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(storage: () => Storage, key: string, value: unknown) {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the demo still works for this page view */
  }
}
const local = () => window.localStorage;

let memory: Store | null = null;
function store(): Store {
  if (!memory) memory = read<Store>(local, DEMO_STORE_KEY) ?? seed();
  return memory;
}
function commit() {
  write(local, DEMO_STORE_KEY, memory);
}

export function getDemoSession(): DemoSession | null {
  return read<DemoSession>(local, SESSION_KEY);
}
export function setDemoSession(s: DemoSession | null) {
  write(local, SESSION_KEY, s);
}
/** New sign-up: fresh store with no profile, so setup runs. */
export function resetDemoStore(withProfile: boolean) {
  memory = seed();
  if (!withProfile) memory.profile = null;
  commit();
}

/* Demo switches: ?demo=slow | error | empty on any app URL. */
function demoMode(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("demo");
}
async function latency() {
  const ms = demoMode() === "slow" ? 4500 : 220;
  await new Promise((r) => setTimeout(r, ms));
}
function maybeFail() {
  if (demoMode() === "error") throw new ApiError(503, "internal", "Couldn't load opportunities.");
}

function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
/* Reference lists: the national files in public/ref once loaded, else the small demo sets above. */
const REF: { majors: Major[]; campuses: Campus[]; districts: District[]; tags: Tag[] } = { majors: MAJORS, campuses: CAMPUSES, districts: DISTRICTS, tags: TAGS };
async function loadRef<K extends keyof typeof REF>(key: K): Promise<(typeof REF)[K]> {
  try {
    const res = await fetch(`/ref/${key}.json`);
    const data: unknown = res.ok ? await res.json() : null;
    if (Array.isArray(data) && data.length) REF[key] = data as (typeof REF)[K];
  } catch {
    /* offline or under test: keep the demo set */
  }
  return REF[key];
}

const label = (slug: string) => REF.tags.find((t) => t.slug === slug)?.label ?? slug;
const majorNames = (ids: number[]) => ids.map((id) => REF.majors.find((m) => m.id === id)?.name ?? "").filter(Boolean);

const allOpportunities = (s: Store) => [...OPPORTUNITIES, ...s.extra];
const deadlineOf = (o: DemoOpportunity) => o.deadlineAt ?? todayWib() + o.daysFromToday * DAY;
const daysLeft = (o: DemoOpportunity) => Math.round((deadlineOf(o) - todayWib()) / DAY);
const deadlineIso = (o: DemoOpportunity) => new Date(deadlineOf(o) + DAY - 1000).toISOString();
const position = (o: DemoOpportunity) => (o.scenePx ? fromScenePx(o.scenePx[0], o.scenePx[1]) : (o.latLng ?? null));

function weights(s: Store): Record<string, number> {
  const w: Record<string, number> = {};
  for (const e of s.events) {
    const age = (Date.now() - Date.parse(e.created_at)) / DAY;
    w[e.tag] = (w[e.tag] ?? 1) * (1 - 0.2 * 0.5 ** (age / 14));
  }
  for (const k of Object.keys(w)) w[k] = Math.max(0.5, w[k]);
  return w;
}

function origins(p: NonNullable<Store["profile"]>) {
  const campus = REF.campuses.find((c) => c.id === p.campus_id) ?? null;
  const home = REF.districts.find((d) => d.code === p.home_district_code) ?? null;
  const pick = p.distance_origin === "home" ? (home ?? campus) : (campus ?? home);
  return {
    campus: campus ? { lat: campus.lat, lng: campus.lng } : null,
    origin: pick ? { lat: pick.lat, lng: pick.lng } : null,
    word: (pick === home && home ? "home" : "campus") as "home" | "campus",
  };
}

function score(o: DemoOpportunity, s: Store): FeedItem & { group: "A" | "B" | "C" } {
  const p = s.profile!;
  const W = weights(s);
  const major = REF.majors.find((m) => m.id === p.major_id) ?? REF.majors[0];
  const { origin, word } = origins(p);
  const pos = position(o);
  const km = o.mode === "online" || !pos ? null : origin ? Math.max(1, Math.round(haversine(origin, pos))) : null;
  const R = p.radius_km;

  const majorOk = o.eligibleMajorIds === null || o.eligibleMajorIds.includes(p.major_id);
  const semOk = o.minSemester === null || p.semester >= o.minSemester;
  const majorV = o.eligibleMajorIds === null ? 0.6 : majorOk ? 1 : 0;

  const hitTopics = o.topicTags.filter((t) => p.tags.includes(t));
  const hitSkills = o.skillTags.filter((t) => p.tags.includes(t));
  const denom = o.topicTags.length + o.skillTags.length;
  const matchV = denom ? (hitTopics.reduce((a, t) => a + (W[t] ?? 1), 0) + hitSkills.length) / denom : 0.5;
  const damped = hitTopics.filter((t) => W[t] !== undefined);

  const distV = km === null ? 1 : km <= R ? 1 - (0.5 * km) / R : (0.25 * R) / km;
  const n = daysLeft(o);
  const prepV = n >= 7 && n <= 30 ? 1 : n > 30 ? 0.7 : n >= 3 ? 0.6 : 0.2;
  const trustV = TRUST_VALUE[o.trust];

  const parts: FitPart[] = [
    {
      key: "major", points: 30 * majorV, max: 30,
      explain: o.eligibleMajorIds === null
        ? `Open to every major, not aimed at ${major.name}: 30 × 0.6 = 18.`
        : majorOk ? `${major.name} is listed by the organizer: full 30.`
          : `Only for ${majorNames(o.eligibleMajorIds).join(" and ")}: 0 points.`,
    },
    {
      key: "match", points: 30 * matchV, max: 30,
      explain: (denom
        ? `Topics ${o.topicTags.map(label).join(", ")}${o.skillTags.length ? `; skills ${o.skillTags.map(label).join(", ")}` : "; no skills asked"}. You match ${hitTopics.length + hitSkills.length} of ${denom}`
        : "No topics listed, so half points") +
        (damped.length ? `, with ${damped.map((t) => `${label(t)} ×${W[t].toFixed(2)}`).join(", ")} from your Not relevant clicks` : "") +
        `: ${fmt(30 * matchV)}.`,
    },
    {
      key: "distance", points: 20 * distV, max: 20,
      explain: km === null ? "Online, no travel: full 20."
        : km <= R ? `Inside your ${R} km radius: 20 × (1 − 0.5 × ${km}/${R}) = ${fmt(20 * distV)}.`
          : `Outside your ${R} km radius: 20 × 0.25 × ${R}/${km} = ${fmt(20 * distV)}. Still listed, after items in range.`,
    },
    {
      key: "prep_time", points: 10 * prepV, max: 10,
      explain: n >= 7 && n <= 30 ? "7 to 30 days left is enough to prepare: full 10."
        : n > 30 ? "More than 30 days away: 7, it can wait."
          : n >= 3 ? "3 to 6 days left: 6, tight but doable." : "Under 3 days: 2, probably too late to prepare.",
    },
    {
      key: "trust", points: 10 * trustV, max: 10,
      explain: `${TRUST_LABEL[o.trust]}: 10 × ${trustV} = ${fmt(10 * trustV)}. The original listing is linked on the card.`,
    },
  ];
  const fit = Math.round(parts.reduce((a, x) => a + x.points, 0));

  const why = [o.eligibleMajorIds === null ? "open to all majors" : majorOk ? "your major is listed" : `not open to ${major.name}`];
  if (hitTopics.length || hitSkills.length) why.push(`matches ${[...hitTopics, ...hitSkills].map(label).join(", ")}`);
  why.push(km === null ? "online" : `${km} km from ${word}${km > R ? ", outside your radius" : ""}`);
  if (n <= 2) why.push(`closes in ${n} days`);
  const whyText = why.join(", ") + ".";

  const eligible = majorOk && semOk;
  const inRadius = km === null || km <= R;
  return {
    id: o.id,
    title: o.title,
    category: o.category,
    organizer: o.organizer,
    mode: o.mode,
    venue_text: o.venue,
    requirements: o.requirements,
    fee: o.fee,
    registration_deadline: deadlineIso(o),
    days_left: n,
    distance_km: km,
    in_radius: inRadius,
    eligible,
    block_reason: !semOk
      ? `For semester ${o.minSemester} and up. You are in semester ${p.semester}.`
      : !majorOk
        ? `Open to ${majorNames(o.eligibleMajorIds!).join(" and ")} only.`
        : null,
    fit,
    fit_parts: parts,
    why: whyText.charAt(0).toUpperCase() + whyText.slice(1),
    trust_level: o.trust,
    primary_source_url: o.sourceUrl,
    source_host: new URL(o.sourceUrl).host,
    last_verified_at: new Date(Date.now() - o.checkedHoursAgo * 3600_000).toISOString(),
    topic_tags: o.topicTags,
    required_skill_tags: o.skillTags,
    min_semester: o.minSemester,
    is_saved: !!s.saved[o.id],
    lat: pos?.lat ?? null,
    lng: pos?.lng ?? null,
    group: !eligible ? "C" : inRadius ? "A" : "B",
  };
}

function rank(items: ReturnType<typeof score>[], mode: Me["fallback_mode"]): FeedItem[] {
  const tie = (a: FeedItem, b: FeedItem) => a.days_left - b.days_left || a.id.localeCompare(b.id);
  const byFit = (a: FeedItem, b: FeedItem) => b.fit - a.fit || tie(a, b);
  const A = items.filter((x) => x.group === "A").sort(byFit);
  const B = mode === "radius_only" ? [] : items.filter((x) => x.group === "B")
    .sort(mode === "nearest_first" ? (a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0) || tie(a, b) : byFit);
  const C = items.filter((x) => x.group === "C" && (mode !== "radius_only" || x.in_radius)).sort(byFit);
  return [...A, ...B, ...C].map((x) => {
    const item: FeedItem & { group?: string } = { ...x };
    delete item.group;
    return item;
  });
}

function requireProfile(): Store & { profile: NonNullable<Store["profile"]> } {
  const s = store();
  if (!getDemoSession()) throw new ApiError(401, "unauthorized", "Log in to continue.");
  if (!s.profile) throw new ApiError(404, "profile_missing", "Finish setup first.");
  return s as Store & { profile: NonNullable<Store["profile"]> };
}

function meOf(s: Store & { profile: NonNullable<Store["profile"]> }): Me {
  const W = weights(s);
  const last: Record<string, string> = {};
  for (const e of s.events) if (!last[e.tag] || e.created_at > last[e.tag]) last[e.tag] = e.created_at;
  const o = origins(s.profile);
  return {
    ...s.profile,
    email: getDemoSession()?.email ?? DEMO_EMAIL,
    learned: Object.keys(W).map((tag) => ({ tag, weight: +W[tag].toFixed(2), last_clicked_at: last[tag] })),
    origin: o.origin,
    campus: o.campus,
    // The demo is a prototype for the whole team, so everyone can open Admin.
    is_admin: true,
    pilot: s.pilot ?? null,
  };
}

/** Same rule as the API: measuring from home needs a home district. */
function requireHomeDistrict(p: { distance_origin: string; home_district_code: string | null }) {
  if (p.distance_origin === "home" && !p.home_district_code)
    throw new ApiError(422, "validation_failed", "Check the highlighted fields.", [{ field: "home_district_code", message: "Pick your home district, or measure from campus." }]);
}

function validate(body: MePatch) {
  const details: { field: string; message: string }[] = [];
  if (body.radius_km !== undefined && (body.radius_km < 1 || body.radius_km > 100)) details.push({ field: "radius_km", message: "Use a radius from 1 to 100 km." });
  if (body.looking_for !== undefined && body.looking_for.length === 0) details.push({ field: "looking_for", message: "Pick at least one type." });
  if (body.semester !== undefined && (body.semester < 1 || body.semester > 14)) details.push({ field: "semester", message: "Pick a semester from 1 to 14." });
  if (details.length) throw new ApiError(422, "validation_failed", "Check the highlighted fields.", details);
}

const pending = (s: Store) => s.queue.filter((q) => !s.decisions[q.id]);

function queueItemOf(q: DemoQueueItem, s: Store): QueueItem {
  const o = q.opportunity;
  const dup = q.duplicateOf ? allOpportunities(s).find((x) => x.id === q.duplicateOf) ?? null : null;
  return {
    id: q.id,
    kind: q.kind,
    title: o.title,
    category: o.category,
    organizer: o.organizer,
    mode: o.mode,
    venue_text: o.venue,
    registration_deadline: deadlineIso(o),
    days_left: daysLeft(o),
    eligible_majors: o.eligibleMajorIds ? majorNames(o.eligibleMajorIds) : null,
    min_semester: o.minSemester,
    requirements: o.requirements,
    fee: o.fee,
    trust_level: o.trust,
    source_name: q.sourceName,
    source_host: new URL(o.sourceUrl).host,
    source_excerpt: q.excerpt,
    evidence: q.evidence,
    reasons: q.reasons,
    duplicate_of: dup ? { id: dup.id, title: dup.title, registration_deadline: deadlineIso(dup) } : null,
  };
}

function submissionOf(x: DemoSubmission, s: Store): Submission {
  const d = s.decisions[x.queueId];
  return { ...x, status: d ? d.status : "pending", review_reason: d?.reason ?? null };
}

function validateSubmission(b: SubmissionInput) {
  const details: { field: string; message: string }[] = [];
  if (b.title.trim().length < 3) details.push({ field: "title", message: "Enter the title as the organizer writes it." });
  if (!b.organizer.trim()) details.push({ field: "organizer", message: "Enter who organizes it." });
  if (!/^https?:\/\/[^\s.]+\.[^\s]+$/.test(b.source_url.trim())) details.push({ field: "source_url", message: "Paste the link to the original page, starting with https://" });
  const deadline = b.registration_deadline ? Date.parse(`${b.registration_deadline}T00:00:00+07:00`) : NaN;
  const days = Math.round((deadline - todayWib()) / DAY);
  if (Number.isNaN(deadline)) details.push({ field: "registration_deadline", message: "Pick the registration deadline." });
  else if (days < 1) details.push({ field: "registration_deadline", message: "This deadline has passed. We only list open opportunities." });
  else if (days > 365) details.push({ field: "registration_deadline", message: "Pick a deadline within the next year." });
  if (b.mode !== "online" && !b.district_code) details.push({ field: "district_code", message: "Pick the district where it takes place." });
  if (details.length) throw new ApiError(422, "validation_failed", "Check the highlighted fields.", details);
  return deadline;
}

export function createMockApi(): WaypointApi {
  return {
    async getMe() {
      await latency();
      return meOf(requireProfile());
    },
    async putMe(body) {
      await latency();
      validate(body);
      const s = store();
      const base = seed().profile!;
      const next = { ...base, tags: [], ...s.profile, ...body, display_name: body.display_name ?? getDemoSession()?.name ?? base.display_name };
      requireHomeDistrict(next);
      s.profile = next;
      commit();
      return meOf(requireProfile());
    },
    async patchMe(body) {
      await latency();
      validate(body);
      const s = requireProfile();
      const next = { ...s.profile, ...body };
      requireHomeDistrict(next);
      s.profile = next;
      commit();
      return meOf(s);
    },
    async deleteMe(confirmEmail) {
      await latency();
      if (confirmEmail.trim().toLowerCase() !== (getDemoSession()?.email ?? "").toLowerCase())
        throw new ApiError(422, "validation_failed", "Type the email you signed up with.");
      memory = null;
      write(local, DEMO_STORE_KEY, null);
      setDemoSession(null);
    },
    async getFeed(query?: FeedQuery) {
      await latency();
      maybeFail();
      const s = requireProfile();
      if (demoMode() === "empty") return [];
      const q = query?.q?.trim().toLowerCase() ?? "";
      const visible = allOpportunities(s).filter((o) => {
        if (s.hidden.includes(o.id)) return false;
        if (query?.category ? o.category !== query.category : !s.profile.looking_for.includes(o.category)) return false;
        if (q && !`${o.title} ${o.organizer} ${o.category.replace(/_/g, " ")} ${o.topicTags.map(label).join(" ")}`.toLowerCase().includes(q)) return false;
        return true;
      });
      return rank(visible.map((o) => score(o, s)), s.profile.fallback_mode);
    },
    async getSaved() {
      await latency();
      maybeFail();
      const s = requireProfile();
      if (demoMode() === "empty") return [];
      return allOpportunities(s).filter((o) => s.saved[o.id])
        .map((o): SavedItem => ({ opportunity: score(o, s), ...s.saved[o.id] }))
        .sort((a, b) => a.opportunity.days_left - b.opportunity.days_left);
    },
    async save(id) {
      await latency();
      const s = requireProfile();
      if (!allOpportunities(s).some((o) => o.id === id)) throw new ApiError(404, "not_found", "This listing has closed.");
      s.saved[id] ??= { saved_at: new Date().toISOString(), muted: false, found_timing: null, outcome: null };
      commit();
    },
    async unsave(id) {
      await latency();
      const s = requireProfile();
      delete s.saved[id];
      commit();
    },
    async patchSaved(id, body: SavedPatch) {
      await latency();
      const s = requireProfile();
      if (!s.saved[id]) throw new ApiError(404, "not_found", "Not in your saved list.");
      s.saved[id] = { ...s.saved[id], ...body };
      commit();
    },
    async getReminders() {
      await latency();
      maybeFail();
      const s = requireProfile();
      if (demoMode() === "empty") return [];
      const today = todayWib();
      const rows: Reminder[] = [];
      for (const o of allOpportunities(s)) {
        const row = s.saved[o.id];
        if (!row) continue;
        const deadline = deadlineOf(o);
        for (const off of [7, 3, 1] as const) {
          const due = deadline - off * DAY;
          if (due < todayWib(Date.parse(row.saved_at))) continue;
          const channels = [s.profile.email_reminders && "email", s.profile.in_app_reminders && "in_app"].filter(Boolean) as ("email" | "in_app")[];
          for (const channel of channels.length ? channels : (["email"] as const)) {
            rows.push({
              id: `${o.id}-${off}-${channel}`,
              opportunity_id: o.id,
              offset_days: off,
              due_on: new Date(due + 7 * 3600_000).toISOString().slice(0, 10),
              channel,
              status: !channels.length || row.muted ? "cancelled" : due < today ? "sent" : "scheduled",
            });
          }
        }
      }
      return rows.sort((a, b) => a.due_on.localeCompare(b.due_on));
    },
    async feedback(opportunityId, kind) {
      await latency();
      const s = requireProfile();
      const o = allOpportunities(s).find((x) => x.id === opportunityId);
      if (!o) throw new ApiError(404, "not_found", "Not found.");
      if (kind === "not_relevant") {
        if (!s.hidden.includes(o.id)) s.hidden.push(o.id);
        if (o.topicTags[0]) s.events.push({ opportunity_id: o.id, tag: o.topicTags[0], created_at: new Date().toISOString() });
      } else {
        s.hidden = s.hidden.filter((h) => h !== o.id);
        const i = s.events.map((e) => e.opportunity_id).lastIndexOf(o.id);
        if (i >= 0) s.events.splice(i, 1);
      }
      commit();
    },
    async joinPilot(pilot_consent_version) {
      await latency();
      const s = requireProfile();
      s.pilot = { pilot_consent_version, joined_at: s.pilot?.joined_at ?? new Date().toISOString(), keep_account: s.pilot?.keep_account ?? false };
      commit();
      return meOf(s);
    },
    async patchPilot(keep_account) {
      await latency();
      const s = requireProfile();
      if (!s.pilot) throw new ApiError(404, "not_found", "You haven't joined the pilot.");
      s.pilot = { ...s.pilot, keep_account };
      commit();
      return meOf(s);
    },
    async rate(opportunityId, _rank, relevant) {
      await latency();
      const s = requireProfile();
      s.ratings = { ...(s.ratings ?? {}), [opportunityId]: relevant };
      commit();
    },
    async impression() {
      requireProfile();
    },
    async resetLearned() {
      await latency();
      requireProfile().events = [];
      commit();
    },
    majors: () => loadRef("majors"),
    campuses: () => loadRef("campuses"),
    districts: () => loadRef("districts"),
    tags: () => loadRef("tags"),

    async submit(body) {
      await latency();
      const s = requireProfile();
      const deadline = validateSubmission(body);
      const today = todayWib();
      if (s.submissions.filter((x) => Date.parse(x.created_at) >= today).length >= SUBMISSIONS_PER_DAY)
        throw new ApiError(429, "rate_limited", "You've sent 5 today. Try again tomorrow.");
      const title = body.title.trim();
      const known = [...allOpportunities(s), ...pending(s).map((q) => q.opportunity)].find((o) => o.title.toLowerCase() === title.toLowerCase());
      if (known) throw new ApiError(409, "conflict", "This is already listed.", [{ opportunity_id: known.id, title: known.title }]);

      const id = `u${Date.now().toString(36)}`;
      const district = REF.districts.find((d) => d.code === body.district_code) ?? null;
      const onsite = body.mode !== "online";
      const opportunity: DemoOpportunity = {
        id,
        category: body.category,
        title,
        organizer: `${body.organizer.trim()}${onsite && district ? ` · ${district.name}` : " · online"}`,
        mode: body.mode,
        daysFromToday: 0,
        deadlineAt: deadline,
        venue: onsite ? (district?.name ?? null) : null,
        requirements: body.requirements?.trim() || null,
        fee: body.fee?.trim() || null,
        eligibleMajorIds: null,
        topicTags: [],
        skillTags: [],
        trust: "reviewed",
        minSemester: null,
        sourceUrl: body.source_url.trim(),
        checkedHoursAgo: 0,
        latLng: onsite && district ? { lat: district.lat, lng: district.lng } : undefined,
      };
      const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(deadline);
      s.queue = [...s.queue, {
        id,
        kind: "submission",
        sourceName: "Student submission (you)",
        excerpt: `Fields as typed in the form: ${title}, organized by ${body.organizer.trim()}, closes ${date}. Source: ${new URL(opportunity.sourceUrl).host}.`,
        evidence: [title, body.organizer.trim(), date],
        reasons: opportunity.requirements ? ["student_submission"] : ["student_submission", "requirements_missing"],
        duplicateOf: null,
        opportunity,
      }];
      const created: DemoSubmission = { id, title, category: body.category, registration_deadline: deadlineIso(opportunity), created_at: new Date().toISOString(), queueId: id };
      s.submissions = [created, ...s.submissions];
      commit();
      return submissionOf(created, s);
    },
    async mySubmissions() {
      await latency();
      maybeFail();
      const s = requireProfile();
      return s.submissions.map((x) => submissionOf(x, s));
    },
    async adminQueue() {
      await latency();
      maybeFail();
      const s = requireProfile();
      return pending(s).map((q) => queueItemOf(q, s));
    },
    async approve(item, body) {
      await latency();
      const s = requireProfile();
      const q = pending(s).find((x) => x.id === item.id);
      if (!q) throw new ApiError(404, "not_found", "This item was already decided.");
      s.extra = [...s.extra, { ...q.opportunity, requirements: body.requirements?.trim() || null, fee: body.fee?.trim() || null, checkedHoursAgo: 0 }];
      s.decisions[q.id] = { status: "approved", reason: null };
      commit();
    },
    async reject(item, reason) {
      await latency();
      const s = requireProfile();
      if (!reason.trim()) throw new ApiError(422, "validation_failed", "Choose a reason to reject.", [{ field: "reason", message: "Choose a reason to reject." }]);
      const q = pending(s).find((x) => x.id === item.id);
      if (!q) throw new ApiError(404, "not_found", "This item was already decided.");
      s.decisions[q.id] = { status: "rejected", reason: reason.trim() };
      commit();
    },
    async adminSources() {
      await latency();
      maybeFail();
      const s = requireProfile();
      return SOURCES.map((x): SourceRow => ({
        id: x.id,
        name: x.name,
        kind: x.kind,
        status: s.sourcesOff.includes(x.id) ? "disabled" : x.status,
        last_success_at: x.lastSuccessHoursAgo === null ? null : new Date(Date.now() - x.lastSuccessHoursAgo * 3600_000).toISOString(),
        consecutive_failures: x.failures,
        last_run: x.lastRun,
      }));
    },
    async setSourceStatus(id, status) {
      await latency();
      const s = requireProfile();
      const src = SOURCES.find((x) => x.id === id);
      if (!src) throw new ApiError(404, "not_found", "Source not found.");
      if (src.status === "blocked") throw new ApiError(409, "conflict", "A blocked source can't be re-enabled. Replace it instead.");
      s.sourcesOff = status === "disabled" ? [...new Set([...s.sourcesOff, id])] : s.sourcesOff.filter((x) => x !== id);
      commit();
    },
  };
}
