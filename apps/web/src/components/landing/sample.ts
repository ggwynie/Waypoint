import type { FeedItem, FitPart } from "@/lib/api";

/*
 * Example listings for the landing page, scored by hand with the § 8 rules for one example student:
 * semester 5, Computer Science, interests Software, UI/UX and Data, skills JavaScript, Figma and SQL,
 * distance measured from campus with a 25 km radius. Highest Fit first. These are fixed numbers, not computed here:
 * the web never ranks (AGENTS.md § 3.2). Every screen that shows them labels them as an example.
 */

// Universitas Bunda Mulia, the campus the example student measures from.
const SAMPLE_CAMPUS = { lat: -6.1281, lng: 106.8327 };

/** Offset in km east and south of the campus, turned into coordinates. */
function at(eastKm: number, southKm: number) {
  return {
    lat: +(SAMPLE_CAMPUS.lat - southKm / 110.57).toFixed(6),
    lng: +(SAMPLE_CAMPUS.lng + eastKm / (111.32 * Math.cos((SAMPLE_CAMPUS.lat * Math.PI) / 180))).toFixed(6),
  };
}

type P = [points: number, explain: string];

function parts(major: P, match: P, distance: P, prep: P, trust: P): FitPart[] {
  return [
    { key: "major", points: major[0], max: 30, explain: major[1] },
    { key: "match", points: match[0], max: 30, explain: match[1] },
    { key: "distance", points: distance[0], max: 20, explain: distance[1] },
    { key: "prep_time", points: prep[0], max: 10, explain: prep[1] },
    { key: "trust", points: trust[0], max: 10, explain: trust[1] },
  ];
}

const DAY = 86_400_000;
const HOUR = 3_600_000;

type Seed = Omit<FeedItem, "registration_deadline" | "last_verified_at" | "is_saved"> & { checkedHoursAgo: number };

const SEEDS: Seed[] = [
  {
    id: "i1", title: "Frontend Developer Intern", category: "internship", organizer: "Startup · 3 months", mode: "onsite",
    venue_text: "Startup office", requirements: "Semester 5+, Computer Science or Information Systems; one web project in a portfolio", fee: "Free to apply",
    days_left: 12, distance_km: 8, in_radius: true, eligible: true, block_reason: null, fit: 95,
    fit_parts: parts(
      [30, "Your major, Computer Science, is listed: full 30."],
      [30, "Matches all 4 topics and skills (Software, UI/UX, JavaScript, Figma): full 30."],
      [16.8, "8 km from campus, inside your 25 km radius: 20 × 0.84 = 16.8."],
      [10, "12 days left is enough to prepare: full 10."],
      [8, "Confirmed by 2 sources: 10 × 0.8 = 8."],
    ),
    why: "Your major is listed, matches Software, UI/UX, JavaScript, Figma, 8 km from campus.",
    trust_level: "corroborated", primary_source_url: "https://careers.example.com/frontend-intern", source_host: "careers.example.com",
    topic_tags: ["software", "ui_ux"], required_skill_tags: ["javascript", "figma"], min_semester: 5, ...at(5.8, 5.5), checkedHoursAgo: 6,
  },
  {
    id: "s1", title: "Data Analytics Workshop", category: "seminar", organizer: "Seminar · free", mode: "online",
    venue_text: null, requirements: "Open to all students; a laptop with a SQL client", fee: "Free",
    days_left: 5, distance_km: null, in_radius: true, eligible: true, block_reason: null, fit: 82,
    fit_parts: parts(
      [18, "Open to all majors: 30 × 0.6 = 18."],
      [30, "Matches both topics and skills (Data, SQL): full 30."],
      [20, "Online, no travel: full 20."],
      [6, "5 days left is tight: 10 × 0.6 = 6."],
      [8, "Confirmed by 2 sources: 10 × 0.8 = 8."],
    ),
    why: "Open to all majors, matches Data, SQL, online.",
    trust_level: "corroborated", primary_source_url: "https://events.example.org/data-analytics", source_host: "events.example.org",
    topic_tags: ["data"], required_skill_tags: ["sql"], min_semester: null, lat: null, lng: null, checkedHoursAgo: 20,
  },
  {
    id: "c1", title: "Smart Campus Hackathon", category: "competition", organizer: "National · teams of 3", mode: "online",
    venue_text: null, requirements: "Teams of 3 active undergraduates; one proposal per team", fee: "Free",
    days_left: 19, distance_km: null, in_radius: true, eligible: true, block_reason: null, fit: 73,
    fit_parts: parts(
      [18, "Open to all majors: 30 × 0.6 = 18."],
      [15, "Matches 2 of 4 topics and skills (Software, JavaScript): 30 × 0.5 = 15."],
      [20, "Online, no travel: full 20."],
      [10, "19 days left is enough to prepare: full 10."],
      [10, "Official source: full 10."],
    ),
    why: "Open to all majors, matches Software, JavaScript, online.",
    trust_level: "official", primary_source_url: "https://hackathon.example.org/smart-campus", source_host: "hackathon.example.org",
    topic_tags: ["software", "ai"], required_skill_tags: ["javascript", "python"], min_semester: null, lat: null, lng: null, checkedHoursAgo: 3,
  },
];

/** The example listings with deadlines and check times placed relative to `now`. */
export function sampleItems(now = Date.now()): FeedItem[] {
  return SEEDS.map(({ checkedHoursAgo, ...s }) => ({
    ...s,
    registration_deadline: new Date(now + s.days_left * DAY).toISOString(),
    last_verified_at: new Date(now - checkedHoursAgo * HOUR).toISOString(),
    is_saved: false,
  }));
}

