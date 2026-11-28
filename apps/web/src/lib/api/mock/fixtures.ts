import type { Campus, Category, District, Major, OpportunityMode, QueueReason, Tag, TrustLevel } from "../types";

/* Demo reference data and listings for the in-browser demo API. Taken from the Dashboard mockup.
 * District codes here are demo slugs, not Kemendagri codes; the real seeds live in db/seeds. */

const LAT0 = -6.1281;
const LNG0 = 106.8327;
const PX_PER_KM = 12;

/** Inverse of the map projection, so mockup pixel offsets from campus become coordinates. */
export function fromScenePx(dxPx: number, dyPx: number) {
  const dxKm = dxPx / PX_PER_KM;
  const dyKm = dyPx / PX_PER_KM;
  return {
    lat: +(LAT0 - dyKm / 110.57).toFixed(6),
    lng: +(LNG0 + dxKm / (111.32 * Math.cos((LAT0 * Math.PI) / 180))).toFixed(6),
  };
}

export const MAJORS: Major[] = [
  "Computer Science",
  "Information Systems",
  "Management",
  "Accounting",
  "Communication Studies",
  "Visual Communication Design",
  "Hospitality and Tourism",
].map((name, i) => ({ id: i + 1, name, slug: name.toLowerCase().replace(/ /g, "_") }));

const CAMPUS_PX: [string, number, number][] = [
  ["Bunda Mulia University, Ancol campus", 0, 0],
  ["Bunda Mulia University, Serpong campus", -380, 330],
  ["Tarumanagara University", -150, 140],
  ["Trisakti University", -170, 160],
  ["BINUS University", -230, 190],
  ["Atma Jaya Catholic University", -40, 330],
  ["University of Indonesia", 60, 520],
];
export const CAMPUSES: Campus[] = CAMPUS_PX.map(([name, x, y], i) => ({
  id: i + 1,
  name,
  district_code: "pademangan",
  ...fromScenePx(x, y),
}));

const REGIONS: Record<string, Record<string, [number, number]>> = {
  "North Jakarta": { Pademangan: [20, 15], "Kelapa Gading": [150, 95], "Tanjung Priok": [90, 25], Penjaringan: [-120, 15] },
  "West Jakarta": { "Grogol Petamburan": [-140, 110], Tambora: [-60, 60], "Kebon Jeruk": [-200, 170] },
  "Central Jakarta": { Kemayoran: [30, 80], "Cempaka Putih": [60, 140], Menteng: [-10, 200] },
  "East Jakarta": { "Pulo Gadung": [130, 170], Cakung: [240, 150] },
  "Tangerang City": { Cipondoh: [-300, 170], Karawaci: [-340, 240] },
};
export const DISTRICTS: District[] = Object.entries(REGIONS).flatMap(([city_name, ds]) =>
  Object.entries(ds).map(([name, [x, y]]) => ({
    code: name.toLowerCase().replace(/ /g, "_"),
    name,
    city_name,
    province_name: city_name === "Tangerang City" ? "Banten" : "DKI Jakarta",
    ...fromScenePx(x, y),
  })),
);

const INTERESTS = ["Software", "Data", "Cyber security", "AI", "UI/UX", "Research", "Marketing", "Finance", "Design", "Public policy", "Accounting", "Entrepreneurship"];
const SKILLS = ["JavaScript", "Python", "SQL", "Figma", "Excel", "Canva", "Public speaking", "Networking", "Copywriting"];
const slug = (s: string) => s.toLowerCase().replace(/\//g, "_").replace(/ /g, "_");
export const TAGS: Tag[] = [
  ...INTERESTS.map((label, i) => ({ id: i + 1, label, slug: slug(label), kind: "interest" as const })),
  ...SKILLS.map((label, i) => ({ id: 100 + i, label, slug: slug(label), kind: "skill" as const })),
];

export type DemoOpportunity = {
  id: string;
  title: string;
  category: Category;
  organizer: string;
  mode: OpportunityMode;
  /** Days to the deadline at demo start; `deadlineAt` (WIB midnight, ms) wins when set. */
  daysFromToday: number;
  deadlineAt?: number;
  venue: string | null;
  requirements: string | null;
  fee: string | null;
  eligibleMajorIds: number[] | null;
  topicTags: string[];
  skillTags: string[];
  trust: TrustLevel;
  minSemester: number | null;
  sourceUrl: string;
  checkedHoursAgo: number;
  scenePx?: [number, number];
  latLng?: { lat: number; lng: number };
};

const CS = 1;
const IS = 2;
const ACC = 4;

export const OPPORTUNITIES: DemoOpportunity[] = [
  { id: "c1", venue: null, requirements: "Teams of 3 active undergraduates; one proposal per team", fee: "Free", category: "competition", title: "Smart Campus Hackathon", organizer: "National · teams of 3", mode: "online", daysFromToday: 19, eligibleMajorIds: null, topicTags: ["software", "ai"], skillTags: ["javascript", "python"], trust: "official", minSemester: null, sourceUrl: "https://hackathon.example.org/smart-campus", checkedHoursAgo: 3 },
  { id: "s1", venue: null, requirements: "Open to all students; bring a laptop with a SQL client", fee: "Free", category: "seminar", title: "Data Analytics Workshop", organizer: "Seminar · free", mode: "online", daysFromToday: 5, eligibleMajorIds: null, topicTags: ["data"], skillTags: ["sql"], trust: "corroborated", minSemester: null, sourceUrl: "https://events.example.org/data-analytics", checkedHoursAgo: 20 },
  { id: "i1", venue: "Startup office", requirements: "Semester 5+, Computer Science or Information Systems; portfolio with one web project; 3 months on site", fee: "Free to apply", category: "internship", title: "Frontend Developer Intern", organizer: "Startup · 3 months", mode: "onsite", daysFromToday: 12, eligibleMajorIds: [CS, IS], topicTags: ["software", "ui_ux"], skillTags: ["javascript", "figma"], trust: "corroborated", minSemester: 5, sourceUrl: "https://careers.example.com/frontend-intern", checkedHoursAgo: 6, scenePx: [70, 66] },
  { id: "p1", venue: "Campus hall", requirements: null, fee: "Rp150,000 per accepted paper", category: "call_for_papers", title: "Student Symposium on Informatics", organizer: "Informatics symposium", mode: "onsite", daysFromToday: 26, eligibleMajorIds: [CS, IS], topicTags: ["research", "ai"], skillTags: ["python"], trust: "corroborated", minSemester: 5, sourceUrl: "https://symposium.example.ac.id/cfp", checkedHoursAgo: 30, scenePx: [180, 196] },
  { id: "s2", venue: "Auditorium", requirements: "Open to all students; register with the online form", fee: null, category: "seminar", title: "Cloud Security Seminar", organizer: "Seminar · free", mode: "onsite", daysFromToday: 9, eligibleMajorIds: null, topicTags: ["cyber_security"], skillTags: [], trust: "reviewed", minSemester: null, sourceUrl: "https://seminar.example.org/cloud-security", checkedHoursAgo: 48, scenePx: [-110, 127] },
  { id: "i2", venue: "Bank head office", requirements: "Semester 7+, Computer Science, Information Systems or Accounting; SQL and Python test", fee: "Free to apply", category: "internship", title: "Data Analyst Intern", organizer: "Bank · 6 months", mode: "onsite", daysFromToday: 15, eligibleMajorIds: [CS, IS, ACC], topicTags: ["data"], skillTags: ["sql", "python"], trust: "corroborated", minSemester: 7, sourceUrl: "https://bank.example.co.id/careers/data-analyst", checkedHoursAgo: 10, scenePx: [-340, 150] },
  { id: "p2", venue: null, requirements: "Original undergraduate paper, 4,000–6,000 words, journal template", fee: "Free", category: "call_for_papers", title: "Undergraduate Informatics Journal", organizer: "Journal · online submission", mode: "online", daysFromToday: 33, eligibleMajorIds: null, topicTags: ["research", "software"], skillTags: [], trust: "official", minSemester: null, sourceUrl: "https://journal.example.ac.id/submit", checkedHoursAgo: 72 },
  { id: "c2", venue: "Campus design lab", requirements: "Teams of 2–3 students; a Figma account", fee: "Rp50,000 per team", category: "competition", title: "Campus UI/UX Sprint", organizer: "Competition · 2 days", mode: "onsite", daysFromToday: 2, eligibleMajorIds: null, topicTags: ["ui_ux"], skillTags: ["figma"], trust: "official", minSemester: null, sourceUrl: "https://sprint.example.org/uiux", checkedHoursAgo: 1, scenePx: [-260, 20] },
];

export const DEMO_EMAIL = "rani@example.com";

export type DemoQueueItem = {
  id: string;
  kind: "opportunity" | "submission";
  sourceName: string;
  excerpt: string;
  evidence: string[];
  reasons: QueueReason[];
  duplicateOf: string | null;
  opportunity: DemoOpportunity;
};

/* Admin review sample from the mockup; names are generic on purpose. */
export const QUEUE: DemoQueueItem[] = [
  {
    id: "q1", kind: "opportunity", sourceName: "Ministry announcements", reasons: ["single_source"], duplicateOf: null,
    excerpt: "Announcement: National Data Science Competition 2026 is organized by the Directorate of Student Affairs. Teams of up to 3 undergraduates. Registration closes 14 December 2026. Submit through the official form.",
    evidence: ["National Data Science Competition 2026", "the Directorate of Student Affairs", "Registration closes 14 December 2026"],
    opportunity: { id: "q1", category: "competition", title: "National Data Science Competition", organizer: "Directorate of Student Affairs · teams of 3", mode: "online", daysFromToday: 24, venue: null, requirements: "Teams of up to 3 active undergraduates; one entry per team", fee: "Free", eligibleMajorIds: null, topicTags: ["data", "ai"], skillTags: ["python", "sql"], trust: "official", minSemester: null, sourceUrl: "https://announcements.example.go.id/data-science", checkedHoursAgo: 0 },
  },
  {
    id: "q2", kind: "opportunity", sourceName: "Regional higher-ed office", reasons: ["requirements_missing"], duplicateOf: null,
    excerpt: "Invitation: Cyber Defense Bootcamp by the Regional Higher Education Office, held online over two days. Register before 1 December 2026. Details in the attached guidebook.",
    evidence: ["Cyber Defense Bootcamp", "the Regional Higher Education Office", "Register before 1 December 2026"],
    opportunity: { id: "q2", category: "seminar", title: "Cyber Defense Bootcamp", organizer: "Regional Higher Education Office · online, 2 days", mode: "online", daysFromToday: 11, venue: null, requirements: null, fee: "Free", eligibleMajorIds: null, topicTags: ["cyber_security"], skillTags: ["networking"], trust: "official", minSemester: null, sourceUrl: "https://higher-ed.example.go.id/bootcamp", checkedHoursAgo: 0 },
  },
  {
    id: "q3", kind: "opportunity", sourceName: "Campus career center", reasons: ["l2_failed"], duplicateOf: null,
    excerpt: "Vacancy: Junior Web Developer Intern at a fintech startup. Remote, 3 months, for Computer Science and Information Systems students. Apply through the career center portal.",
    evidence: ["Junior Web Developer Intern", "a fintech startup"],
    opportunity: { id: "q3", category: "internship", title: "Junior Web Developer Intern", organizer: "Fintech startup · remote, 3 months", mode: "online", daysFromToday: 16, venue: null, requirements: "Semester 5+, Computer Science or Information Systems; one web project in a portfolio", fee: "Free to apply", eligibleMajorIds: [1, 2], topicTags: ["software"], skillTags: ["javascript"], trust: "official", minSemester: 5, sourceUrl: "https://career.example.ac.id/vacancies/junior-web", checkedHoursAgo: 0 },
  },
  {
    id: "q4", kind: "opportunity", sourceName: "Regional higher-ed office", reasons: ["possible_duplicate"], duplicateOf: "c2",
    excerpt: "Competition: UI/UX Sprint for Campus Apps by the campus design club. Two days on campus. Closes 22 November 2026.",
    evidence: ["UI/UX Sprint for Campus Apps", "the campus design club", "Closes 22 November 2026"],
    opportunity: { id: "q4", category: "competition", title: "UI/UX Sprint for Campus Apps", organizer: "Campus design club · 2 days", mode: "online", daysFromToday: 2, venue: null, requirements: "Teams of 2–3 students", fee: "Rp50,000 per team", eligibleMajorIds: null, topicTags: ["ui_ux"], skillTags: ["figma"], trust: "reviewed", minSemester: null, sourceUrl: "https://higher-ed.example.go.id/uiux-sprint", checkedHoursAgo: 0 },
  },
  {
    id: "q5", kind: "submission", sourceName: "Student submission", reasons: ["student_submission"], duplicateOf: null,
    excerpt: "Link submitted by a student. Fields as typed in the form: Mobile App Hackathon, closes 11 December 2026.",
    evidence: ["Mobile App Hackathon", "closes 11 December 2026"],
    opportunity: { id: "q5", category: "competition", title: "Mobile App Hackathon", organizer: "Student tech community · online", mode: "online", daysFromToday: 21, venue: null, requirements: "Teams of 3–4 students", fee: "Free", eligibleMajorIds: null, topicTags: ["software"], skillTags: ["javascript"], trust: "reviewed", minSemester: null, sourceUrl: "https://techcommunity.example.org/hackathon", checkedHoursAgo: 0 },
  },
];

export type DemoSource = {
  id: number;
  name: string;
  kind: "official" | "aggregator" | "campus";
  status: "ok" | "degraded" | "blocked";
  lastSuccessHoursAgo: number | null;
  failures: number;
  lastRun: { pages: number; new: number; published: number; needs_review: number } | null;
};

export const SOURCES: DemoSource[] = [
  { id: 1, name: "Ministry announcements", kind: "official", status: "ok", lastSuccessHoursAgo: 11, failures: 0, lastRun: { pages: 12, new: 2, published: 1, needs_review: 1 } },
  { id: 2, name: "Campus career center", kind: "campus", status: "ok", lastSuccessHoursAgo: 11, failures: 0, lastRun: { pages: 8, new: 3, published: 2, needs_review: 1 } },
  { id: 3, name: "Regional higher-ed office", kind: "official", status: "ok", lastSuccessHoursAgo: 11, failures: 0, lastRun: { pages: 10, new: 2, published: 0, needs_review: 2 } },
  { id: 4, name: "Campus events page", kind: "campus", status: "degraded", lastSuccessHoursAgo: 59, failures: 3, lastRun: null },
  { id: 5, name: "Campus journals", kind: "campus", status: "ok", lastSuccessHoursAgo: 11, failures: 0, lastRun: { pages: 5, new: 1, published: 1, needs_review: 0 } },
  { id: 6, name: "Central bank internship page", kind: "official", status: "blocked", lastSuccessHoursAgo: null, failures: 0, lastRun: null },
];
