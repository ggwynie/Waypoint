/* Dates written in source text (English or Indonesian), used to cross-check a listing's deadline in Admin. */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januari: 1,
  feb: 2, february: 2, februari: 2, peb: 2, pebruari: 2,
  mar: 3, march: 3, maret: 3,
  apr: 4, april: 4,
  may: 5, mei: 5,
  jun: 6, june: 6, juni: 6,
  jul: 7, july: 7, juli: 7,
  aug: 8, august: 8, agu: 8, agt: 8, agustus: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, okt: 10, oktober: 10,
  nov: 11, november: 11, nop: 11, nopember: 11,
  dec: 12, december: 12, des: 12, desember: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null);

/** Every full date (with a year) in the text, as YYYY-MM-DD. */
export function datesIn(text: string): string[] {
  const out: string[] = [];
  const push = (v: string | null) => v && !out.includes(v) && out.push(v);
  const t = text.toLowerCase();
  for (const m of t.matchAll(/\b(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{4})\b/g)) push(MONTHS[m[2]] ? iso(+m[3], MONTHS[m[2]], +m[1]) : null);
  for (const m of t.matchAll(/\b([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\b/g)) push(MONTHS[m[1]] ? iso(+m[3], MONTHS[m[1]], +m[2]) : null);
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) push(iso(+m[1], +m[2], +m[3]));
  for (const m of t.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) push(iso(+m[3], +m[2], +m[1]));
  return out;
}

/** Calendar date of an ISO timestamp in Asia/Jakarta (WIB, UTC+7, no DST). */
export function wibDate(isoTime: string): string {
  const d = new Date(Date.parse(isoTime) + 7 * 3600_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Dates the source text states that differ from the listing's deadline; empty when they agree or no date is stated. */
export function deadlineMismatch(quotes: string[], deadlineIso: string): string[] {
  const found = [...new Set(quotes.flatMap(datesIn))];
  const want = wibDate(deadlineIso);
  return found.length && !found.includes(want) ? found : [];
}
