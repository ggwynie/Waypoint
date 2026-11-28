import type { FeedItem } from "./api/types";

const OFFSETS = [7, 3, 1];

function escapeText(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 wants lines of at most 75 octets, continued with a leading space. */
function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let chunk = "";
  for (const ch of line) {
    if (new TextEncoder().encode(chunk + ch).length > (out.length ? 74 : 75)) {
      out.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  out.push(chunk);
  return out.join("\r\n ");
}

/** Deadline date in WIB as YYYYMMDD, plus the following day for the all-day end. */
function wibDates(iso: string) {
  const wib = new Date(Date.parse(iso) + 7 * 3600_000);
  const next = new Date(wib.getTime() + 86_400_000);
  const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  return { start: ymd(wib), end: ymd(next) };
}

/** An all-day event on the deadline with alerts 7, 3 and 1 days before. */
export function deadlineIcs(item: FeedItem, now = new Date()) {
  const { start, end } = wibDates(item.registration_deadline);
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waypoint//Saved deadline//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${item.id}@waypoint`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${escapeText(`Deadline: ${item.title}`)}`,
    `DESCRIPTION:${escapeText(`${item.organizer}\n${item.primary_source_url}`)}`,
    `URL:${item.primary_source_url}`,
    ...OFFSETS.flatMap((d) => ["BEGIN:VALARM", "ACTION:DISPLAY", `TRIGGER:-P${d}D`, `DESCRIPTION:${escapeText(`${item.title} closes in ${d} ${d === 1 ? "day" : "days"}`)}`, "END:VALARM"]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function calendarFileName(item: FeedItem) {
  const slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "deadline";
  return `waypoint-${slug}.ics`;
}

export function downloadDeadline(item: FeedItem) {
  const url = URL.createObjectURL(new Blob([deadlineIcs(item)], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = calendarFileName(item);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
