import { datesIn, deadlineMismatch, wibDate } from "./dates";

describe("datesIn", () => {
  it("reads English and Indonesian day-month-year dates", () => {
    expect(datesIn("Closes 22 November 2026")).toEqual(["2026-11-22"]);
    expect(datesIn("Batas pendaftaran 5 Desember 2026")).toEqual(["2026-12-05"]);
    expect(datesIn("Deadline: 3 Agt. 2027")).toEqual(["2027-08-03"]);
  });

  it("reads month-first, ISO and numeric dates", () => {
    expect(datesIn("Due Dec 9, 2026")).toEqual(["2026-12-09"]);
    expect(datesIn("until 2026-12-09")).toEqual(["2026-12-09"]);
    expect(datesIn("tutup 09/12/2026")).toEqual(["2026-12-09"]);
  });

  it("ignores dates without a year and impossible dates", () => {
    expect(datesIn("Closes 22 November")).toEqual([]);
    expect(datesIn("40/13/2026")).toEqual([]);
  });
});

describe("deadline cross-check", () => {
  it("uses the WIB calendar day of the stored UTC deadline", () => {
    // 16:59:59 UTC is 23:59:59 WIB the same day.
    expect(wibDate("2026-11-30T16:59:59Z")).toBe("2026-11-30");
    // 17:30 UTC is already the next day in WIB.
    expect(wibDate("2026-11-30T17:30:00Z")).toBe("2026-12-01");
  });

  it("flags a source date that differs from the deadline", () => {
    expect(deadlineMismatch(["Closes 22 November 2026"], "2026-11-30T16:59:59Z")).toEqual(["2026-11-22"]);
    // The quote and the excerpt often state the same date; report it once.
    expect(deadlineMismatch(["Closes 22 November 2026", "Two days. Closes 22 November 2026."], "2026-11-30T16:59:59Z")).toEqual(["2026-11-22"]);
  });

  it("stays quiet when the dates agree or the source states none", () => {
    expect(deadlineMismatch(["Closes 30 November 2026"], "2026-11-30T16:59:59Z")).toEqual([]);
    expect(deadlineMismatch(["Campus design club"], "2026-11-30T16:59:59Z")).toEqual([]);
  });
});
